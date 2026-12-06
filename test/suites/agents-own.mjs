// Any agent CLI by name (Settings › Agents & Models › Agents › Your Own Agents: shared/ownagents.js,
// server/agents.js own, the /api/agents/own routes), and the built-in agents added with it (Kiro CLI,
// Kimi Code, Auggie, Droid, Mistral Vibe), with stand-ins for every program: never a real agent CLI.
//   - Checked: a program and its arguments only, never a line for a shell. Refused, saying why: shell
//     characters (& ; | $ ` quotes > <), a program by a relative path, a word that can't be seen, no
//     name, a name another agent has, no flag for a first message after one, resume words with shell
//     characters. Nothing refused is saved.
//   - Saved: it's an agent like the others: in /api/agent-kinds (New Agent, Home, the phone), the
//     catalog, found on PATH or by its full path. Started with its arguments as a list, its first
//     message one argument after its flag, as its last, or typed in, and never an option or a shell's
//     (an opening "-", "$(…)", quotes and ";" reach it as they are). Not found: where Bridge AI looked
//     (each PATH folder, or the full path and that it isn't there or can't be run), as it's saved and
//     as it's started. Started again after a restart, with its resume words (or fresh without them).
//   - A settings file edited by hand: one that can't be used is left out and said so. Taken out: gone
//     from the lists, the default agent no longer it, and one still asked for says it isn't there.
//   - Back Up & Move: a backup carries them; from the file they're added only when ticked, each one
//     checked again, one that's here already left as it is.
//   - The built-in ones: found by their programs, started as their docs say, Kimi Code only with More
//     Models on, and those that resume (Kiro CLI, Kimi Code, Mistral Vibe) start again in their
//     folder's last conversation after a restart, the others fresh.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, sleep, IS_WIN, ROOT, OUT } from '../lib/harness.mjs'

const { ok, skip, done } = checks('agents-own')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }

// ---------- The checks, in-process ----------
process.env.BRIDGE_HOME = path.join(OUT, 'agents-own-unit')
const own = await import('../../shared/ownagents.js')
await part('checks', async () => {
  const taken = ['Claude Code', 'Codex', 'Kiro CLI', 'Shell', 'Any model']
  const good = own.checkOwn({ name: '  Kiro​  Beta ', command: '  kiro-cli   chat --agent=dev ', firstMessage: 'flag', flag: '-p', resume: '--resume' }, { taken })
  ok(good.kind === 'custom-kiro-beta' && good.name === 'Kiro Beta' && good.command === 'kiro-cli chat --agent=dev' && good.flag === '-p' && good.resume === '--resume', 'one that can be: its name made plain, its command as single-spaced words, a kind of its own', good)
  const refused = (x, re, what) => { try { own.checkOwn({ name: 'Mine', command: 'mine', ...x }, { taken }); ok(false, `refused: ${what}`, x) } catch (e) { ok(re.test(e.message), `refused: ${what}, saying why`, e.message) } }
  refused({ command: 'mine && rm -rf ~' }, /"&" can't be in the command.*never through a shell/, 'commands joined with &&')
  refused({ command: 'mine; touch pwned' }, /";" can't be in the command/, 'a ; in a word')
  refused({ command: 'mine | tee out' }, /"\|" can't/, 'a pipe')
  refused({ command: 'mine $HOME' }, /"\$" can't/, 'a variable')
  refused({ command: 'mine `id`' }, /Quotes can't/, 'backticks')
  refused({ command: 'mine "two words"' }, /Quotes can't/, 'quotes')
  refused({ command: 'mine > out.txt' }, /">" can't/, 'a redirect')
  refused({ command: 'bin/mine' }, /full path/, 'a program by a relative path')
  refused({ command: '/opt/../bin/sh' }, /without \. or \.\./, 'a path through ..')
  refused({ command: '--yolo mine' }, /starts with the program/, 'a command that starts with an option')
  refused({ command: 'mine‮chat' }, /can't be seen/, 'a word with a character that can\'t be seen')
  refused({ command: '' }, /Give the command/, 'no command')
  refused({ name: '  ' }, /Give it a name/, 'no name')
  refused({ name: 'codex' }, /There's an agent called codex already/, 'a name another agent has, whatever its case')
  refused({ name: 'x'.repeat(41) }, /40 characters/, 'a name over 40 characters')
  refused({ firstMessage: 'flag', flag: '' }, /Give the flag/, 'after a flag, with no flag')
  refused({ firstMessage: 'flag', flag: 'prompt' }, /starting with -/, 'a flag that isn\'t one')
  refused({ resume: '--resume; id' }, /";" can't be in how it resumes/, 'resume words with a shell character')
  ok(own.kindFor('Kiro', ['custom-kiro']) === 'custom-kiro-2' && own.kindFor('日本語') === 'custom-agent', 'a kind taken gets a number; a name with no letters a-z, custom-agent')
  const p = (how, flag = '') => own.partsOf({ command: 'mine --tui', firstMessage: how, flag, resume: '-c' })
  ok(JSON.stringify(p('type').start('hi')) === '["--tui"]' && !p('type').promptArg && JSON.stringify(p('last').start('hi')) === '["--tui","hi"]' && JSON.stringify(p('flag', '-p').start('hi')) === '["--tui","-p","hi"]' && JSON.stringify(p('type').again) === '["--tui","-c"]', 'started: its first message typed in, as its last argument or after its flag; again with its resume words', { type: p('type').start('hi'), last: p('last').start('hi'), flag: p('flag', '-p').start('hi') })
  const read = own.readOwn([{ kind: 'custom-a', name: 'A', command: 'a' }, { kind: 'custom-b', name: 'B', command: 'b | c' }, { kind: 'nope', name: 'C', command: 'c' }, { kind: 'custom-a', name: 'A2', command: 'a2' }], { builtIn: taken })
  ok(read.agents.length === 1 && read.problems.length === 3 && /B was left out: "\|"/.test(read.problems[0]) && /C was left out: its kind/.test(read.problems[1]) && /another with the kind custom-a/.test(read.problems[2]), 'read back from settings typed by hand: the ones that can be used, and why each other one was left out', read)
  ok(own.lineOf({ command: 'mine', firstMessage: 'last', flag: '', resume: '' }, { prompt: "it's done" }) === "mine 'it'\\''s done'", 'shown as you\'d type it, the message quoted')
})
await part('the command line', async () => {
  // As the built-in runtime starts it: the words quoted for /bin/sh one by one, in BRIDGE_RUN, never
  // parsed by your login shell; the message made plain and never an option.
  const spawn = await import('../../server/runtime/spawn.js')
  const msg = spawn.forCommandLine('--yolo $(touch pwned) "x"; rm -rf ~', false)
  const d = own.partsOf({ command: 'mine --tui', firstMessage: 'flag', flag: '-p', resume: '' })
  const [, argv, env] = spawn.shellCommand('/kit/bin/mine', d.start(msg), null, '/kit')
  ok(argv.join(' ').includes("eval \"$BRIDGE_RUN\"") && env.BRIDGE_RUN.includes(`/kit/bin/mine --tui -p ' --yolo $(touch pwned) "x"; rm -rf ~'`), 'its command goes in BRIDGE_RUN, each word quoted for /bin/sh, the message one word that starts with a space, not "-"', env.BRIDGE_RUN)
})

if (IS_WIN) { skip('your own agents started, found and resumed', 'the stand-ins log as POSIX programs here'); process.exit(done().fail ? 1 : 0) }

// ---------- In Bridge AI ----------
// A stand-in agent: says how it was started (its arguments, its folder) and what's typed into it, in
// <home>/<name>.log, and stays up.
const STAND_IN = `const fs = require('node:fs'), path = require('node:path'), os = require('node:os')
const log = path.join(os.homedir(), path.basename(process.argv[1], '.cjs') + '.log')
fs.appendFileSync(log, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() }) + '\\n')
process.stdout.write('ready> ')
process.stdin.on('data', (d) => fs.appendFileSync(log, JSON.stringify({ typed: String(d) }) + '\\n'))
setInterval(() => {}, 1000)
`
const kit = await startKit('agents-own')
const logOf = (n) => { try { return fs.readFileSync(path.join(kit.home, `${n}.log`), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }
const starts = (n) => logOf(n).filter((x) => x.args)
const said = async (n, count = 1) => { await until(async () => starts(n).length >= count, 15000, 200); return starts(n)[count - 1] || null }
const folder = (n) => { const d = path.join(kit.home, 'code', n); fs.mkdirSync(d, { recursive: true }); return d }
const refusedBy = (p) => p.then((r) => ({ ok: true, r }), (e) => ({ ok: false, message: e.message, status: e.status }))
const config = () => JSON.parse(fs.readFileSync(path.join(kit.data, 'config.json'), 'utf8'))
try {
  const mine = kit.program('myagent', STAND_IN)
  await part('added', async () => {
    const bad = await refusedBy(kit.api('/agents/own', { name: 'Sneaky', command: 'myagent; touch pwned', firstMessage: 'last' }))
    ok(!bad.ok && /";" can't be in the command/.test(bad.message) && !config().customAgents, 'a command with a shell character is refused, saying why, and nothing is saved', bad)
    const taken = await refusedBy(kit.api('/agents/own', { name: 'Codex', command: 'myagent' }))
    ok(!taken.ok && /There's an agent called Codex already/.test(taken.message), 'a built-in agent\'s name is refused', taken.message)
    const r = await kit.api('/agents/own', { name: 'My Agent', command: 'myagent --tui', firstMessage: 'flag', flag: '-p', resume: '--continue' })
    ok(r.agent?.kind === 'custom-my-agent' && r.found === mine && !r.why, 'saved, and said to be found on PATH, at its path', r)
    ok(JSON.stringify(config().customAgents) === JSON.stringify([{ kind: 'custom-my-agent', name: 'My Agent', command: 'myagent --tui', firstMessage: 'flag', flag: '-p', resume: '--continue' }]), 'kept in your settings (customAgents)', config().customAgents)
    const kinds = await kit.api('/agent-kinds')
    ok(kinds.some((k) => k.kind === 'custom-my-agent' && k.label === 'My Agent' && k.path === mine && k.own), 'among the agents New Agent, Home and the phone offer', kinds.map((k) => k.kind))
    const again = await refusedBy(kit.api('/agents/own', { name: 'my agent', command: 'myagent' }))
    ok(!again.ok && /already/.test(again.message), 'a second one by that name is refused')
  })
  await part('started', async () => {
    const d = folder('site')
    const message = '--dangerously-skip-permissions $(touch pwned) "quoted"; rm -rf ~'
    const out = await kit.api('/agents/launch', { kind: 'custom-my-agent', cwd: d, label: 'Site', prompt: message })
    const got = await said('myagent')
    ok(!!out.paneId && JSON.stringify(got?.args) === JSON.stringify(['--tui', '-p', ` ${message}`]) && got.cwd === d, 'started in its folder with its words, the first message after its flag, one argument, as it was written and never an option', got)
    await sleep(500)
    const pwned = [d, kit.home].filter((x) => fs.existsSync(path.join(x, 'pwned')))
    ok(!pwned.length, 'and nothing in the message ran', pwned)
    const fleet = await kit.api('/fleet')
    ok(fleet.agents.some((a) => a.paneId === out.paneId && a.kindLabel === 'My Agent'), 'it\'s in the fleet by its name (the sidebar, ⌘K, the phone)', fleet.agents.map((a) => a.kindLabel))
    // Changed: its first message typed in once it's up.
    const ch = await kit.api('/agents/own/custom-my-agent', { name: 'My Agent', command: 'myagent', firstMessage: 'type', resume: '--continue' }, 'PUT')
    ok(ch.agent?.firstMessage === 'type' && ch.found === mine, 'changed, and found again', ch)
    await kit.api('/agents/launch', { kind: 'custom-my-agent', cwd: folder('docs'), label: 'Docs', prompt: 'write the docs' })
    const two = await said('myagent', 2)
    const typed = await until(async () => logOf('myagent').some((x) => x.typed && x.typed.includes('write the docs')), 20000, 300)
    ok(JSON.stringify(two?.args) === '[]' && !!typed, 'one that takes it typed in: started with nothing on its command line, the message typed in once it\'s up', { two, log: logOf('myagent').slice(-3) })
  })
  await part('not found', async () => {
    const ghost = await kit.api('/agents/own', { name: 'Ghost', command: '/nowhere/at/all/ghost --tui' })
    ok(ghost.found === null && /Bridge AI looked for \/nowhere\/at\/all\/ghost, and there's nothing there/.test(ghost.why), 'a full path that isn\'t there: saved, and said, with the path looked at', ghost)
    const bare = await kit.api('/agents/own', { name: 'Phantom', command: 'phantom-cli' })
    ok(bare.found === null && /looked for phantom-cli in each folder on your PATH \(.*\/bin.*\), and it isn't in any of them/.test(bare.why), 'a name on no PATH folder: said, with the folders looked in', bare.why)
    fs.writeFileSync(path.join(kit.home, 'notrun'), '#!/bin/sh\n', { mode: 0o644 })
    const plain = await kit.api('/agents/own', { name: 'Not Runnable', command: `${kit.home}/notrun` })
    ok(plain.found === null && /can't run it as a program \(chmod \+x/.test(plain.why), 'a file that can\'t be run: said, and how to make it one', plain.why)
    const cat = await kit.api('/agents/catalog')
    const g = cat.find((a) => a.kind === 'custom-ghost')
    ok(g && !g.installed && /nothing there/.test(g.why) && g.own?.command === '/nowhere/at/all/ghost --tui', 'Settings lists it as not found, saying where it looked', g)
    const kinds = await kit.api('/agent-kinds')
    ok(!kinds.some((k) => k.kind === 'custom-ghost'), 'and New Agent doesn\'t offer it')
    const start = await refusedBy(kit.api('/agents/launch', { kind: 'custom-ghost', cwd: folder('x'), label: 'X', prompt: 'hi' }))
    ok(!start.ok && /Ghost can't start: Bridge AI looked for \/nowhere\/at\/all\/ghost, and there's nothing there\. Its command is in Settings › Agents & Models › Agents › Your Own Agents/.test(start.message), 'started anyway (the API, a routine, Chief of Staff), it says why it can\'t and where to change it', start.message)
    const home = await kit.api('/agents/own', { name: 'In Home', command: '~/bin/mine2' })
    fs.mkdirSync(path.join(kit.home, 'bin'), { recursive: true })
    fs.writeFileSync(path.join(kit.home, 'bin', 'mine2'), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
    const later = (await kit.api('/agents/catalog')).find((a) => a.kind === 'custom-in-home')
    ok(home.found === null && later?.installed && later.path === path.join(kit.home, 'bin', 'mine2'), '~/ is your home folder, and one installed after it was added is found when Settings looks again', later)
  })
  await part('read back', async () => {
    const c = config()
    fs.writeFileSync(path.join(kit.data, 'config.json'), JSON.stringify({ ...c, customAgents: [...c.customAgents, { kind: 'custom-by-hand', name: 'By Hand', command: 'thing && other' }] }))
    await kit.api('/settings', { trials: c.trials || {} }, 'PATCH') // (as Settings does: the file read again)
    const o = await kit.api('/agents/own')
    ok(o.problems.some((p) => /^By Hand was left out: "&" can't be in the command/.test(p)) && !o.agents.some((a) => a.kind === 'custom-by-hand') && o.win === false && o.herdr === false, 'one typed into config.json by hand that can\'t be used: left out, and said why', o.problems)
  })
  await part('built in', async () => {
    for (const n of ['kiro-cli', 'auggie', 'droid', 'vibe', 'kimi']) kit.program(n, STAND_IN)
    const cat = await kit.api('/agents/catalog')
    const by = Object.fromEntries(cat.map((a) => [a.kind, a]))
    ok(['kiro', 'auggie', 'droid', 'vibe'].every((k) => by[k]?.installed) && by.kiro.label === 'Kiro CLI' && by.auggie.label === 'Auggie' && by.droid.label === 'Droid' && by.vibe.label === 'Mistral Vibe', 'Kiro CLI, Auggie, Droid and Mistral Vibe are found by their programs', cat.filter((a) => ['kiro', 'auggie', 'droid', 'vibe'].includes(a.kind)))
    ok(!by.kimi, 'Kimi Code isn\'t offered while More Models is off (Moonshot\'s, as its models are)')
    const missing = await refusedBy(kit.api('/agents/launch', { kind: 'kimi', cwd: folder('k'), label: 'K', prompt: 'hi' }))
    ok(!missing.ok && /off to start with/.test(missing.message), 'and asked for, it says how to turn it on', missing.message)
    await kit.api('/settings', { moreModels: true }, 'PATCH')
    const cat2 = await kit.api('/agents/catalog')
    ok(cat2.find((a) => a.kind === 'kimi')?.installed, 'with More Models on, Kimi Code is found too')
    for (const [kind, program] of [['kiro', 'kiro-cli'], ['auggie', 'auggie'], ['droid', 'droid'], ['vibe', 'vibe'], ['kimi', 'kimi']]) await kit.api('/agents/launch', { kind, cwd: folder(kind), label: kind, prompt: 'fix the header' }).then(() => said(program))
    const args = Object.fromEntries(['kiro-cli', 'auggie', 'droid', 'vibe', 'kimi'].map((n) => [n, starts(n)[0]?.args]))
    ok(JSON.stringify(args) === JSON.stringify({ 'kiro-cli': ['chat', 'fix the header'], auggie: ['fix the header'], droid: ['fix the header'], vibe: ['fix the header'], kimi: [] }), 'each started as its docs say: kiro-cli chat "…", auggie "…", droid "…", vibe "…", and kimi with its first message typed in', args)
    const typed = await until(async () => logOf('kimi').some((x) => x.typed && x.typed.includes('fix the header')), 20000, 300)
    ok(!!typed, 'Kimi Code\'s first message is typed in once it\'s up', logOf('kimi'))
  })
  await part('started again', async () => {
    // Bridge AI quits and opens again (agents stop with it here): each starts again in its folder.
    const before = Object.fromEntries(['myagent', 'kiro-cli', 'auggie', 'droid', 'vibe', 'kimi'].map((n) => [n, starts(n).length]))
    await kit.restart()
    for (const [n, c] of Object.entries(before)) await said(n, c + 1)
    const again = Object.fromEntries(Object.entries(before).map(([n, c]) => [n, starts(n).slice(c).map((x) => x.args)]))
    ok(JSON.stringify(again.myagent) === JSON.stringify([['--continue'], ['--continue']]), 'your own, with its resume words: started again in its last conversation, in each of its folders', again.myagent)
    ok(JSON.stringify(again['kiro-cli']) === '[["chat","--resume"]]' && JSON.stringify(again.vibe) === '[["--continue"]]' && JSON.stringify(again.kimi) === '[["--continue"]]', 'Kiro CLI, Mistral Vibe and Kimi Code go on with their folder\'s last conversation', again)
    ok(JSON.stringify(again.auggie) === '[[]]' && JSON.stringify(again.droid) === '[[]]', 'Auggie and Droid, whose resuming isn\'t kept to a folder, start fresh', again)
  })
  await part('backed up', async () => {
    const PASS = 'a long passphrase'
    const file = await kit.api('/backup/file', { passphrase: PASS })
    const o = await kit.api('/backup/open', { file: JSON.stringify(file), passphrase: PASS })
    const here = o.plan.agents.find((a) => a.name === 'My Agent')
    ok(o.plan.optIn.includes('agents') && here?.skip === 'it\'s here already' && here.command === 'myagent', 'a backup carries them, each with its command; from a file they\'re ticked by you, and one here already is left', o.plan.agents)
    await kit.api('/backup/discard', { id: o.id }).catch(() => {})
    await kit.api('/agents/own/custom-my-agent', null, 'DELETE')
    const o2 = await kit.api('/backup/open', { file: JSON.stringify(file), passphrase: PASS })
    const r0 = await kit.api('/backup/apply', { id: o2.id, parts: { bots: false, connections: false, chief: false } })
    ok(!r0.agents?.length && !(await kit.api('/agents/own')).agents.some((a) => a.name === 'My Agent'), 'not ticked: not added')
    const o3 = await kit.api('/backup/open', { file: JSON.stringify(file), passphrase: PASS })
    const r = await kit.api('/backup/apply', { id: o3.id, parts: { bots: false, connections: false, chief: false, agents: true } })
    const back = (await kit.api('/agents/own')).agents.find((a) => a.name === 'My Agent')
    ok(r.agents?.some((a) => a.name === 'My Agent') && back?.command === 'myagent' && back.resume === '--continue', 'ticked: added as it was', { r: r.agents, back })
  })
  await part('taken out', async () => {
    await kit.api('/settings', { defaultAgent: 'custom-my-agent' }, 'PATCH')
    const r = await kit.api('/agents/own/custom-my-agent', null, 'DELETE')
    ok(r.ok && !r.agents.some((a) => a.kind === 'custom-my-agent') && config().defaultAgent === undefined, 'taken out, and the default agent no longer it', { agents: r.agents.map((a) => a.kind), def: config().defaultAgent })
    const kinds = await kit.api('/agent-kinds')
    const gone = await refusedBy(kit.api('/agents/launch', { kind: 'custom-my-agent', cwd: folder('y'), label: 'Y' }))
    ok(!kinds.some((k) => k.kind === 'custom-my-agent') && !gone.ok && /isn't in Settings › Agents & Models › Agents › Your Own Agents any more/.test(gone.message), 'gone from the lists, and asked for, it says it isn\'t there any more', gone.message)
    const nope = await refusedBy(kit.api('/agents/own/claude', null, 'DELETE'))
    ok(!nope.ok && /isn't one of your own agents/.test(nope.message), 'a built-in agent can\'t be taken out')
  })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-2000))
} finally {
  kit.stop()
}
void ROOT
process.exit(done().fail ? 1 : 0)
