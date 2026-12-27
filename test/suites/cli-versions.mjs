// Chat against each new version of Claude Code and Codex (scripts/chatlogs.mjs, cli-versions.yml):
// what Chat knows of their logs against what its readers really look at; made-up logs, as they are
// and changed as a new version might change them, each held against Chat; the stand-in CLIs taken
// through the whole conversation; which version is taken, where a real CLI may run, and the workflow.
// No real CLI, no network and nothing of this computer's.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { checks, OUT, ROOT, IS_WIN } from '../lib/harness.mjs'

const { ok, done } = checks('cli-versions')
const base = path.join(OUT, 'kits', `cli-versions-${process.pid}`)
for (const d of ['home', 'data', 'logs', 'bin']) fs.mkdirSync(path.join(base, d), { recursive: true })
const home = fs.realpathSync(path.join(base, 'home'))
// (Before the readers are loaded: never this computer's own logs.)
Object.assign(process.env, { HOME: home, USERPROFILE: home, BRIDGE_HOME: path.join(base, 'data') })
delete process.env.CODEX_HOME
delete process.env.CLAUDE_CONFIG_DIR
if (os.homedir() !== home) throw new Error('the home isn\'t this suite\'s')
const { KNOWN } = await import('../../scripts/chatlogs/known.js')
const { shapesOf } = await import('../../scripts/chatlogs/compare.mjs')
const { TURNS } = await import('../../scripts/chatlogs/conversation.js')
const { mayRun, drive } = await import('../../scripts/chatlogs/drive.mjs')
const { pick, installedIn } = await import('../../scripts/chatlogs/version.mjs')
const { callsFor } = await import('../../scripts/chatlogs/model.mjs')
const { madeUp } = await import('../lib/clilogs.mjs')
const { samples, readsOf, driftOf, kindsNamed } = await import('../lib/logreads.mjs')

// ---------- What's written down is what the readers do ----------
const seen = await readsOf({ home, ...samples(home) }, KNOWN)
const drift = driftOf(seen, KNOWN)
ok(!drift.length, 'known.js says what Chat\'s readers look at in a log, no more and no less', drift.slice(0, 12).join('\n'))
const readers = [path.join(ROOT, 'server', 'transcripts.js'), path.join(ROOT, 'server', 'codexcode.js'), path.join(ROOT, 'server', 'whosechat.js'), path.join(ROOT, 'server', 'edits.js')]
// (Antigravity CLI's own kind; what a changed file and a picture say of themselves.)
const OTHERS = ['PLANNER_RESPONSE', 'add', 'delete', 'base64']
ok(!kindsNamed(readers, KNOWN, OTHERS).length, 'and has every kind of entry the readers name', kindsNamed(readers, KNOWN, OTHERS).join(', '))
const without = (kind, change) => { const k = structuredClone(KNOWN); change(k[kind]); return k }
{
  const less = without('claude', (k) => { delete k.reads['derived-from'].needs['sessions[].via'] })
  ok(driftOf(seen, less).some((d) => /Chat reads sessions\[\]\.via of "derived-from"/.test(d)), 'a field the readers look at and known.js doesn\'t have is found')
  const more = without('codex', (k) => { k.reads.turn_context.needs['payload.mood'] = 'text' })
  ok(driftOf(seen, more).some((d) => /says Chat reads payload\.mood of "turn_context" entries, and it doesn't/.test(d)), 'so is one it says is read that nobody reads')
  const kind = without('codex', (k) => { delete k.reads['event_msg thread_rolled_back'] })
  ok(kindsNamed(readers, kind, OTHERS).join() === 'thread_rolled_back', 'and a kind the readers name that it doesn\'t have')
}

// ---------- Logs, changed as a new version might change them ----------
// Each in a home and a process of its own, as the readers take their folders from the home.
const check = (folder, ...more) => new Promise((resolve) => {
  const p = spawn(process.execPath, [path.join(ROOT, 'scripts', 'chatlogs.mjs'), 'check', folder, ...more], { env: { ...process.env, HOME: home }, stdio: ['ignore', 'pipe', 'pipe'] })
  let [out, err] = ['', '']
  p.stdout.on('data', (d) => { out += d })
  p.stderr.on('data', (d) => { err += d })
  p.on('close', (code) => resolve({ code, out, err }))
})
// What nobody may find in a report: what was said, what was run, where, and any id.
const SECRETS = [...TURNS.flatMap((t) => [t.text, t.reply, t.command, t.from, t.to, t.file]).filter(Boolean), 'marigold', 'lantern', 'kettle', 'walnut', 'pepper', 'copper', 'shop', 'secret', os.userInfo().username]
const leaks = (text) => [...SECRETS.filter((s) => text.toLowerCase().includes(String(s).toLowerCase())), ...(text.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/g) || []), ...(text.match(/\d{4}-\d{2}-\d{2}/g) || [])]

const said = (e) => e.type === 'user' && typeof e.message?.content === 'string' && !/^</.test(e.message.content) && !e.isCompactSummary
const fork = (was, id) => ({ type: 'derived-from', v: 1, sessionId: id, sessions: [{ type: 'claude_code_session', id: was, via: 'fork' }] })
const item = (type) => (e) => e.payload?.item?.type === type
const CASES = [
  // As they are now, and what each has done before that Chat follows since.
  { name: 'Claude Code as it is', kind: 'claude', green: true, quiet: true },
  { name: 'Codex as it is', kind: 'codex', green: true, quiet: true },
  { name: 'like 2.1.354: resumed, it goes on in a new file that says so and has it all', kind: 'claude', green: true, change: { resume: (l) => l.moveTo({ first: fork, all: true }) }, news: [/split over 2 files: it goes on in another one from a message after resuming on.*says which one it carries on, and has what came before too\. Chat follows it there/] },
  { name: 'like 2.1.354: summed up, it goes on in a new file', kind: 'claude', green: true, change: { compact: (l) => { l.change = {}; l.compacted(); l.moveTo({ first: fork, all: true }) } }, news: [/split over 2 files: .*from a message after \/compact on.*Chat follows it there/] },
  { name: 'a message sent while it worked, logged as an attachment', kind: 'claude', green: true, change: { entry: (e) => (said(e) && e.message.content === TURNS[3].text ? { ...e, type: 'attachment', message: undefined, attachment: { type: 'queued_command', prompt: e.message.content, commandMode: 'prompt' } } : e) } },
  { name: '/model logged as a system entry', kind: 'claude', green: true, change: { entry: (e) => (/command-name>\/model|Set model to/.test(e.message?.content || '') ? { ...e, type: 'system', subtype: 'local_command', content: e.message.content, message: undefined } : e) } },
  { name: 'big lines of its own between the messages', kind: 'claude', green: true, quiet: true, change: { entry: (e) => (said(e) ? [{ type: 'api-request-blob', data: 'x'.repeat(600000) }, e] : e) } },
  { name: 'steps as calls of their own, not as code', kind: 'codex', green: true, change: { entry: (e) => {
    const p = e.payload
    if (item('CommandExecution')(e)) return null
    if (p.type === 'custom_tool_call' && /exec_command/.test(p.input)) return { ...e, payload: { type: 'function_call', name: 'exec_command', call_id: p.call_id, arguments: JSON.stringify({ cmd: TURNS[1].command }) } }
    return e
  } } },
  { name: 'tomorrow\'s day folder', kind: 'codex', green: true, quiet: true, change: { file: (f) => { const d = new Date(Date.now() + 864e5); return f.replace(/sessions[\\/]\d+[\\/]\d+[\\/]\d+/, path.join('sessions', String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0'))) } } },
  { name: 'rewound: on in a file of its own that says from where', kind: 'codex', green: true, turns: TURNS.filter((t) => t.does !== 'edit'), change: { resume: (l) => {
    const [file, end, id] = [l.file, fs.statSync(l.file).size, l.id]
    l.file = file.replace(/\.jsonl$/, '_0f0f0f0f-1111-4222-8333-444444444444.jsonl')
    l.meta({ history_base: { thread_id: id, end_byte_offset: end } })
  } }, news: [/split over 2 files: .*says which one it carries on, and doesn't have what came before\. Chat follows it there/] },
  // New, and nothing missing.
  { name: 'a new kind of entry and a new field', kind: 'claude', green: true, change: { entry: (e) => (said(e) ? [{ type: 'mood-ring', colour: 'secret blue' }, { ...e, weather: 'secret rain' }] : e) }, news: [/A kind of entry never seen before: `mood-ring` \(8 times\)/, /Fields never seen before in `user` entries: `weather` \(text\)/] },
  { name: 'names somebody chose where a kind and a field are', kind: 'codex', green: true, change: { entry: (e) => (e.type === 'turn_context' ? [{ type: 'event_msg', timestamp: e.timestamp, payload: { type: 'the secret plan.txt' } }, { ...e, 'my secret/file': 1 }] : e) }, news: [/A kind of entry never seen before: `event_msg \(a name not shown\)`/, /Fields never seen before in `turn_context` entries: `\(a name not shown\)` \(a number\)/] },
  { name: 'the logs under another name', kind: 'codex', green: true, change: { file: (f) => f.replace('rollout-', 'thread-') }, news: [/^A log named another way: `~\/\.codex\/sessions\/<time>\/<time>\/<time>\/\*-<time>-<id>\.jsonl`/] },
  // What Chat would miss.
  { name: 'on in a new file that doesn\'t say so', kind: 'codex', change: { resume: (l) => l.moveTo({ all: true }) }, miss: [/^Your messages would be missing from Chat \(a message after resuming; a message after \/compact\): in another file than the one Chat reads/, /^Its answers would be missing/], news: [/doesn't say that it carries another on, and has what came before too\. Chat doesn't go on to it/] },
  { name: 'your messages under another kind', kind: 'claude', change: { entry: (e) => (said(e) ? { ...e, type: 'human_turn' } : e) }, miss: [/^Your messages would be missing from Chat \(the first message; .*\): logged in `human_turn` entries/], news: [/never seen before: `human_turn` \(8 times\)/] },
  { name: 'turns under another kind', kind: 'codex', change: { entry: (e) => (e.type === 'response_item' && e.payload.type === 'message' ? { ...e, type: 'turn_record' } : e) }, miss: [/^Your messages? would be missing from Chat/, /^Its answers? would be missing from Chat/], news: [/never seen before: `turn_record`/] },
  { name: 'your words as a list of another kind of block', kind: 'claude', change: { entry: (e) => (said(e) ? { ...e, message: { ...e.message, content: [{ type: 'rich_text', body: e.message.content }] } } : e) }, miss: [/^Your messages would be missing from Chat/], news: [/A kind of block never seen before in `user` entries: `rich_text` \(8 times\)/] },
  { name: 'a field of another type', kind: 'claude', change: { entry: (e) => (e.type === 'assistant' && e.message.content[0].type === 'text' ? { ...e, message: { ...e.message, content: { text: e.message.content[0].text } } } : e) }, miss: [/^`message\.content` in `assistant` entries is a group now \(8 of 11\)\. Chat takes text or a list/, /^Its answers would be missing from Chat/] },
  { name: 'a field that\'s gone', kind: 'claude', change: { entry: (e) => ({ ...e, timestamp: undefined, at: e.timestamp }) }, miss: [/^`user` entries have no `timestamp` \(17 of 17\)\. Chat needs it/], news: [/`user` entries: `at` \(text\)/] },
  { name: 'a step\'s field that\'s gone', kind: 'codex', change: { entry: (e) => (item('CommandExecution')(e) ? { ...e, payload: { ...e.payload, item: { ...e.payload.item, command: undefined, line: 'x' } } } : e) }, miss: [/^`event_msg item_completed CommandExecution` entries have no `payload\.item\.command` \(1 of 1\)/] },
  { name: 'the edit under another tool\'s name', kind: 'claude', change: { entry: (e) => { const b = e.message?.content?.[0]; return b?.name === 'Edit' ? { ...e, message: { ...e.message, content: [{ ...b, name: 'Change' }] } } : e } }, miss: [/^Chat doesn't show the file it changed/] },
  { name: 'its own words logged as yours', kind: 'codex', change: { entry: (e) => (e.type === 'turn_context' ? [e, { type: 'response_item', timestamp: e.timestamp, payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Keep the secret rules in mind.' }] } }] : e) }, miss: [/^Chat shows \d+ messages? as yours that you didn't send/] },
  { name: 'each message twice', kind: 'claude', change: { entry: (e) => { if (!said(e)) return e; const uuid = `${e.uuid.slice(0, -4)}ffff`; return [{ ...e, uuid }, { ...e, parentUuid: uuid }] } }, miss: [/^Chat shows your message 2 times \(the first message\)/] },
  { name: 'the logs in another folder', kind: 'claude', change: { file: (f) => f.replace('projects', 'threads') }, miss: [/^No log where Chat looks for one \(`~\/\.claude\/projects\/\*\/<id>\.jsonl`\)/, /kept in `~\/\.claude\/threads\/[^`]*<id>\.jsonl`, where Chat doesn't look/] },
  { name: 'the logs with another ending', kind: 'codex', change: { file: (f) => f.replace(/\.jsonl$/, '.ndjson') }, miss: [/^No log where Chat looks for one/, /kept in `~\/\.codex\/sessions\/<time>\/<time>\/<time>\/rollout-<time>-<id>\.ndjson`, where Chat doesn't look/] },
  { name: 'lines that aren\'t JSON', kind: 'codex', change: { entry: (e) => (item('AgentMessage')(e) ? '{"type": secret\n' : e) }, miss: [/^8 lines of its logs can't be read as JSON/] },
]
const run = async (c) => {
  const folder = path.join(base, 'logs', c.name.replace(/[^a-z0-9]+/gi, '-').slice(0, 60))
  madeUp(folder, { kind: c.kind, change: { ...c.change }, turns: c.turns })
  const [json, words] = [await check(folder, '--json'), await check(folder)]
  let r = null
  try { r = JSON.parse(json.out) } catch { /* said below */ }
  const say = r ? [...r.miss.map((x) => `misses: ${x}`), ...r.untried.map((x) => `not tried: ${x}`), ...r.news.map((x) => `new: ${x}`)].join('\n') : json.err
  const right = r && (c.green ? !r.miss.length : r.miss.length) && !r.untried.length && (!c.quiet || !r.news.length)
    && (c.miss || []).every((x) => r.miss.some((s) => x.test(s))) && (c.news || []).every((x) => r.news.some((s) => x.test(s)))
  ok(right, `${c.kind === 'claude' ? 'Claude Code' : 'Codex'}, ${c.name}: ${c.green ? 'Chat shows it all' : 'what Chat would miss is said'}`, say)
  ok(json.code === (c.green ? 0 : 1) && words.code === json.code, `  and it ends ${c.green ? 'well' : 'red'}`, `${json.code} ${words.code}`)
  const got = leaks(words.out + json.out)
  ok(words.out.startsWith('## ') && !got.length, '  with nothing in the report of what was said, or where', got.join(' | '))
}
// (Three at a time: each is two short processes.)
const queue = [...CASES]
await Promise.all([1, 2, 3].map(async () => { for (let c; (c = queue.shift());) await run(c) }))

// What's written down is what finds a new kind: with one taken out of it, it shows as new.
for (const [kind, k, e] of [['claude', 'derived-from', { type: 'derived-from', sessions: [] }], ['codex', 'event_msg thread_rolled_back', { type: 'event_msg', payload: { type: 'thread_rolled_back', num_turns: 1 } }]]) {
  const less = without(kind, (K) => { delete K.reads[k] })
  ok(shapesOf(kind, [e]).kinds.get(k).how === 'read' && shapesOf(kind, [e], less[kind]).kinds.get(k).how === 'new', `${k} would have been new before Chat knew it`)
}
// A home without a script to go by: the shapes alone.
{
  const { folder } = madeUp(path.join(base, 'logs', 'shapes'), { kind: 'claude', change: { entry: (e) => (said(e) ? { ...e, type: 'human_turn' } : e) } })
  const r = await check(path.join(folder, 'home'), 'claude')
  ok(r.code === 0 && /Shapes only/.test(r.out) && /never seen before: `human_turn`/.test(r.out) && !leaks(r.out).length, 'logs with no conversation written down are held against what\'s known, shapes only', r.out.slice(0, 600) + r.err)
}

// ---------- Which version ----------
{
  const now = Date.parse('2026-12-27T12:00:00Z')
  const ago = (d) => new Date(now - d * 864e5).toISOString()
  const times = { created: ago(400), modified: ago(0), '2.1.9': ago(90), '2.1.340': ago(20), '2.1.350': ago(14.2), '2.1.351': ago(13.9), '2.1.358': ago(0.2), '2.2.0-beta.1': ago(30), '2.1.350-linux-x64': ago(15), '99.0.0-alpha.3': ago(40) }
  const no = (f) => { try { f(); return '' } catch (e) { return e.message } }
  ok(pick(times, { now }).version === '2.1.350', 'by itself it takes the newest version that\'s been out for 14 days, never a beta or a platform\'s own')
  ok(pick(times, { now, asked: '2.1.340' }).version === '2.1.340', 'or the one asked for')
  ok(/has been out for 0 days\. Packages wait 14 days/.test(no(() => pick(times, { now, asked: '2.1.358' }))), 'one that\'s too new is refused, with why')
  ok(pick(times, { now, asked: '2.1.358', anyAge: true }).version === '2.1.358' && pick(times, { now, anyAge: true }).version === '2.1.358', 'unless any age was asked for')
  ok(/no version 3\.0\.0/.test(no(() => pick(times, { now, asked: '3.0.0' }))), 'one npm doesn\'t have is refused')
  const odd = ['latest', '2.1', '2.1.350-linux-x64', '2.1.350 && id', '$(id)', '../../x', '--any-age', 'constructor', '2.1.350\n', '']
  ok(odd.every((v) => /Not a version number/.test(no(() => pick({ ...times, [v]: ago(90) }, { now, asked: v })))), 'and anything but a plain version number is', odd.filter((v) => !/Not a version number/.test(no(() => pick({ ...times, [v]: ago(90) }, { now, asked: v })))).join(' | '))
  const put = (dir, version, file) => { const at = path.join(base, 'cli', dir, 'node_modules', '@openai', 'codex'); fs.mkdirSync(path.join(at, 'bin'), { recursive: true }); fs.writeFileSync(path.join(at, 'package.json'), JSON.stringify({ version })); if (file) fs.writeFileSync(path.join(at, file), ''); return path.join(base, 'cli', dir) }
  const got = installedIn('codex', put('a', '0.180.0', 'bin/codex.js'))
  ok(got.version === '0.180.0' && got.program.endsWith(path.join('bin', 'codex.js')) && /no way to start/.test(no(() => installedIn('codex', put('b', '0.180.0', null)))), 'an installed one is found by its package, and one that can\'t start without its install scripts says so')
}

// ---------- Where a real CLI may run ----------
{
  const program = '/srv/cli/node_modules/@openai/codex/bin/codex.js'
  const there = { program, url: 'http://127.0.0.1:4000', platform: 'linux', env: { CI: 'true', GITHUB_ACTIONS: 'true' }, net: { lo: [{ internal: true }] } }
  ok(mayRun(there) === null, 'a real CLI runs on GitHub\'s Linux machines, without a network')
  ok(/never on somebody's computer/.test(mayRun({ ...there, platform: 'darwin' })) && /never on somebody's computer/.test(mayRun({ ...there, platform: 'win32' })), 'never on a Mac, or on Windows')
  ok([{}, { CI: 'true' }, { GITHUB_ACTIONS: 'true' }, { CI: '1', GITHUB_ACTIONS: '1' }].every((env) => /only run on GitHub's machines/.test(mayRun({ ...there, env }))), 'never outside CI')
  ok(['https://127.0.0.1:4000', 'http://localhost:4000', 'http://127.0.0.1.example.com', 'http://example.com@127.0.0.1.example.com', 'http://a:b@127.0.0.1', 'http://0.0.0.0:4000', 'http://[::1]:4000', '', null].every((url) => /has to be the stand-in one, on 127\.0\.0\.1/.test(mayRun({ ...there, url }))), 'never against another address') // private-ok: made-up addresses
  ok(/can reach nothing but the machine itself/.test(mayRun({ ...there, net: { lo: [{ internal: true }], eth0: [{ internal: false }] } })), 'and never where there\'s a network')
  const folder = path.join(base, 'refused')
  const no = await drive({ kind: 'codex', program, folder, say: () => {} }).then(() => '', (e) => e.message)
  ok((process.platform === 'linux' ? /only run|network|no such program/ : /never on somebody's computer/).test(no) && !fs.existsSync(folder), 'refused, it makes nothing and starts nothing', no)
}
{
  const [cmd, edit] = [{ does: 'command', command: 'echo hi' }, { does: 'edit', file: 'a', path: '/a', from: 'x', to: 'y', after: 'y' }]
  const names = (kind, t, tools) => callsFor(kind, t, tools).calls.map((c) => c.name).join()
  ok(names('claude', edit, [{ name: 'Read' }, { name: 'Edit' }]) === 'Read,Edit' && names('codex', cmd, [{ type: 'custom', name: 'exec' }]) === 'exec' && names('codex', cmd, [{ name: 'shell_command' }]) === 'shell_command' && names('codex', edit, [{ type: 'custom', name: 'apply_patch' }]) === 'apply_patch', 'the stand-in model asks for a step with whichever tool the CLI offers')
  const grouped = callsFor('codex', cmd, [{ type: 'namespace', name: 'box', tools: [{ type: 'function', name: 'exec_command' }] }]).calls[0]
  ok(grouped?.name === 'exec_command' && grouped.group === 'box', 'also one that comes in a group of tools', JSON.stringify(grouped))
  const why = callsFor('claude', cmd, [{ name: 'Terminal' }, { type: 'custom', name: 'my secret\n::error::x' }]).why
  ok(/offers no tool/.test(why) && /Terminal \(tool\), \* \(custom\)\)/.test(why), 'and says so when it knows none of them, with which it offers', why)
}

// ---------- The whole of it, with the stand-in CLIs ----------
if (IS_WIN) ok(true, '(the stand-in CLIs are taken through it on macOS and Linux: a real one only runs on Linux)')
else {
  const go = async (name) => {
    const program = path.join(base, 'bin', `${name}.mjs`)
    fs.symlinkSync(path.join(ROOT, 'test', 'stand-ins', 'chat-cli.mjs'), program)
    const folder = path.join(base, 'driven', name)
    const [told, seen] = [[], []]
    await drive({ kind: name.split('.')[0], program, folder, version: '9.9.9', pace: { quiet: 400, answer: 20000, again: 3000 }, say: (s) => told.push(s), look: (step, lines) => seen.push({ step, lines }) })
    return { told, seen, folder, ...(await check(folder)) }
  }
  const [c, x, m, r, q, s, a] = await Promise.all(['claude', 'codex', 'claude.moves', 'codex.renamed', 'claude.quits', 'codex.stuck', 'claude.asks'].map((n) => go(n).catch((e) => ({ told: [], seen: [], out: '', err: e.message }))))
  const all = (o) => TURNS.every((t) => o.told.includes(`done: ${t.step}`))
  for (const [o, n] of [[c, 'Claude Code'], [x, 'Codex']]) ok(all(o) && o.code === 0 && o.out.includes(`## ${n} 9.9.9 and Chat`) && /Chat shows everything/.test(o.out), `a stand-in ${n} goes through every step in its terminal, and Chat shows it all`, `${o.told.join('\n')}\n${o.out}${o.err}`)
  ok(all(m) && m.code === 0 && /split over 2 files.*Chat follows it there/.test(m.out), 'one that moves to a new file when it\'s resumed is seen to, and Chat follows', `${m.told.join('\n')}\n${m.out}${m.err}`)
  ok(r.code === 1 && /Your messages would be missing from Chat.*`response_item human_turn`/.test(r.out), 'one that logs your messages another way is red', `${r.told.join('\n')}\n${r.out}${r.err}`)
  ok(q.code === 1 && /Not everything could be tried/.test(q.out) && /A shell command: it closed by itself \(code 3\)/.test(q.out) && /A message after \/clear: the one before it/.test(q.out), 'one that closes by itself is red, with what couldn\'t be tried', `${q.told.join('\n')}\n${q.out}${q.err}`)
  ok(s.code === 1 && /The first message: the model was never asked/.test(s.out), 'and one that never asks the model', `${s.told.join('\n')}\n${s.out}${s.err}`)
  ok(all(a) && a.code === 0, 'one that asks whether the model is really to be switched gets its Yes', `${a.told.join('\n')}\n${a.out}${a.err}`)
  ok(!c.seen.length && !x.seen.length && s.seen.length === 1 && s.seen[0].step === TURNS[0].step && s.seen[0].lines.some((l) => /Ready\./.test(l)), 'when a step doesn\'t go through, what was on the screen is there to be looked at', JSON.stringify(s.seen))
  const got = [c, x, m, r, q, s, a].flatMap((o) => leaks(`${o.told.join('\n')}\n${o.out}`))
  ok(!got.length, 'and nothing of the conversation is in what it prints', got.join(' | '))
  const env = JSON.stringify(process.env)
  const inside = fs.readFileSync(path.join(c.folder || base, 'said.json'), 'utf8')
  ok(!/stand-in"|ANTHROPIC_AUTH_TOKEN/.test(inside) && !/ANTHROPIC_BASE_URL/.test(env), 'its settings stay with it')
}

// ---------- The workflow ----------
{
  const dir = path.join(ROOT, '.github', 'workflows')
  const yml = fs.readFileSync(path.join(dir, 'cli-versions.yml'), 'utf8').replace(/\r\n/g, '\n')
  const code = yml.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n')
  const runs = []
  code.split('\n').forEach((l, i, a) => {
    const m = /^(\s*)(?:- )?run: (.*)$/.exec(l)
    if (!m) return
    if (m[2] !== '|') { runs.push(m[2]); return }
    const body = []
    for (let j = i + 1; j < a.length && (!a[j].trim() || a[j].startsWith(`${m[1]}  `)); j++) body.push(a[j].slice(m[1].length + 2))
    runs.push(body.join('\n'))
  })
  ok(/\npermissions:\n {2}contents: read\n(?! )/.test(code) && (code.match(/permissions:/g) || []).length === 1 && !/secrets\.|secrets:|github\.token/.test(code), 'the workflow can read the code and nothing else, and has no secrets')
  ok(runs.length >= 5 && runs.every((r) => !r.includes('${{')), 'what\'s typed into it never becomes part of a shell line', runs.filter((r) => r.includes('${{')).join('\n'))
  if (!IS_WIN) ok(runs.every((r) => spawnSync('bash', ['-n'], { input: r }).status === 0), 'and its shell lines are whole')
  const others = fs.readdirSync(dir).filter((f) => f !== 'cli-versions.yml').map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n')
  const uses = [...code.matchAll(/uses: (\S+)/g)].map((m) => m[1])
  ok(uses.length && uses.every((u) => /@[0-9a-f]{40}$/.test(u) && others.includes(u)), 'its actions are pinned as the other workflows\' are', uses.join(', '))
  ok(/npm install [^\n]*--ignore-scripts/.test(code) && (code.match(/docker run /g) || []).length === 2 && (code.match(/docker run [^\n]*--network none --read-only --cap-drop ALL --security-opt no-new-privileges/g) || []).length === 2, 'the CLI is downloaded without its scripts, and runs and is read only in containers with no network')
  ok(/\n {2}schedule:\n {4}- cron: '\d+ \d+ \* \* \*'/.test(code) && /ANY_AGE: \$\{\{ inputs\.any-age \|\| github\.event_name == 'schedule' \}\}/.test(code), 'it runs every day, on the newest versions; run by hand, a version waits its 14 days unless it\'s told otherwise')
  const first = runs.findIndex((r) => /chatlogs\.mjs version/.test(r))
  const guard = (cli, asked) => spawnSync('bash', ['-e', '-c', runs[first].replace(/^node .*$/m, 'echo taken')], { env: { PATH: process.env.PATH, CLI: cli, ASKED: asked, ANY_AGE: 'false' }, encoding: 'utf8' })
  if (!IS_WIN) ok(guard('claude', '').stdout === 'taken\n' && guard('codex', '0.180.0').stdout === 'taken\n' && ['latest', '1.2.3; id', '--any-age', '1.2.3-beta.1', '$(id)', '1.2.3\nid'].every((v) => { const g = guard('claude', v); return g.status === 1 && !g.stdout.includes('taken') }) && guard('sh', '').status === 1, 'and a version is checked to be a plain number before anything uses it')
}

process.exit(done().fail ? 1 : 0)
