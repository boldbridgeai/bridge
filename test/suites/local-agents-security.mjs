// Who and what an agent on a model of this computer's can be reached by, and what it goes by of yours
// (server/localagents.js, localgate.js, llm.js, talk.js, signins.js), with the stand-ins of
// local-agents. (Its key, who can reach the address, and its end with Bridge AI's: local-agents.mjs.)
//   What's asked with a good key and isn't a request: turned down, and Bridge AI goes on.
//   llama-server: where no other account can take its place, and on a port, only once it's ours.
//   Yours, kept and never widened: trust under the folder's own path, a sandbox, stricter settings,
//     rules; what you take back is taken back here; a project can't widen what Codex may do, and what
//     it refuses OpenCode counts.
//   A model that isn't marked for an agent isn't started, by anyone.
//   What it was asked and said stays out of what the Chief of Staff is told; and it has no account
//     to sign in to.
import fs from 'node:fs'
import http from 'node:http'
import { connect } from 'node:net'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { checks, until, sleep, TEST } from '../lib/harness.mjs'
import { localKit, E4B, OSS } from '../lib/localagents.mjs'
import { opencodeRules } from '../../server/localagents.js'
import { listenersIn } from '../../server/llm.js'
import { snapshot } from '../../server/talk.js'
import { make as signIns } from '../../server/signins.js'
import { promptSafe } from '../../server/promptsafe.js'

const { ok, skip, done } = checks('local-agents-security')
const IS_WIN = process.platform === 'win32'
const server = (f) => JSON.stringify(new URL(`../../server/${f}`, import.meta.url).href)
const kit = await localKit('local-agents-security', { config: { keepAgents: false }, env: { BRIDGE_LOCAL_BODY_MS: '1500' } })
const put = (f, s) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s) }
const HERE = path.join(kit.data, 'local-agents')
const json = (f) => JSON.parse(kit.read(f) || '{}')
const alive = async () => (await fetch(`${kit.url}/api/config`).then((r) => r.status, () => 0)) === 200
try {
  const shop = kit.project('shop')
  const repo = path.join(shop, 'cloned')
  fs.mkdirSync(path.join(repo, '.git'), { recursive: true })
  const claude = { sandbox: { enabled: true, allowUnsandboxedCommands: false, filesystem: { denyRead: ['~/.ssh'] } }, disableSkillShellExecution: true, permissions: { defaultMode: 'plan', ask: ['Bash(git push:*)'] } }
  put(path.join(kit.home, '.claude', 'settings.json'), JSON.stringify(claude))
  const trusted = (on) => put(path.join(kit.home, '.claude.json'), JSON.stringify({ projects: { [shop]: { hasTrustDialogAccepted: on }, [path.join(kit.home, 'else')]: { hasTrustDialogAccepted: true } } }))
  trusted(true)
  const toml = (s) => put(path.join(kit.home, '.codex', 'config.toml'), s)
  toml(`sandbox_mode = "read-only"\n[projects.${JSON.stringify(shop)}]\ntrust_level = "trusted"\n`)
  put(path.join(kit.home, '.codex', 'rules', 'team.rules'), 'prefix_rule(pattern=["git","push"], decision="allow")\n')
  put(path.join(kit.home, '.config', 'opencode', 'opencode.json'), JSON.stringify({ permission: { read: 'ask', bash: { 'git status*': 'allow' }, external_directory: 'deny' } }))
  put(path.join(shop, 'opencode.json'), JSON.stringify({ permission: { bash: { 'npm publish*': 'deny', '*': 'allow' }, edit: 'allow', read: { '*.env': 'deny' } } }))

  // ---------- What it goes by of yours ----------
  const pane = await kit.start('claude', E4B, { cwd: repo })
  const cl = kit.started('claude').at(-1)
  const arg = (s, n) => s.args[s.args.indexOf(n) + 1]
  const projects = () => json(path.join(HERE, 'claude', '.claude.json')).projects || {}
  ok(projects()[shop]?.hasTrustDialogAccepted === true && !projects()[repo] && Object.keys(projects()).length === 1, 'a repository in a folder you trust isn\'t marked trusted itself: the folder is, and Claude Code asks as it would', projects())
  const set = json(path.join(HERE, 'claude', 'settings.json'))
  ok(JSON.stringify(set.sandbox) === JSON.stringify(claude.sandbox) && set.disableSkillShellExecution === true && set.permissions.ask[0] === 'Bash(git push:*)', 'the sandbox you\'ve set for Claude Code holds here too', set)
  ok(arg(cl, '--permission-mode') === 'plan', 'and its plan mode, when you\'ve chosen nothing else for it', cl.args)
  // (It answers the question about this one itself, in its own folder.)
  const at = path.join(HERE, 'claude', '.claude.json')
  put(at, JSON.stringify({ ...json(at), projects: { ...projects(), [repo]: { hasTrustDialogAccepted: true } } }))
  await kit.close(pane)

  const cx = await kit.start('codex', E4B, { cwd: shop })
  const confOf = (s) => Object.fromEntries(s.args.flatMap((a, i) => (s.args[i - 1] === '-c' ? [[a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)]] : [])))
  const c1 = kit.started('codex').at(-1)
  ok(arg(c1, '--sandbox') === 'read-only' && arg(c1, '--ask-for-approval') === 'on-request', 'Codex set to change nothing without asking: it asks here too', c1.args.slice(-8))
  const conf = confOf(c1)
  ok(conf['sandbox_workspace_write.network_access'] === 'false' && conf['sandbox_workspace_write.writable_roots'] === '[]', 'a project\'s own settings can\'t give its sandbox the network, or more folders', conf)
  ok(conf['features.shell_snapshot'] === 'false' && conf['shell_environment_policy.exclude'] === '["BRIDGE_LOCAL_KEY"]', 'and its key is in no copy of your shell\'s environment, nor given to the commands it runs')
  const rules = () => { try { return fs.readdirSync(path.join(HERE, 'codex', 'rules')) } catch { return [] } }
  const itsToml = () => kit.read(path.join(HERE, 'codex', 'config.toml'))
  ok(rules().join() === 'yours-team.rules' && itsToml().includes(`[projects.${JSON.stringify(shop)}]\ntrust_level = "trusted"`), 'what you\'ve allowed it, and the folders you trust, count')
  await kit.close(cx)

  // ---------- Taken back ----------
  fs.rmSync(path.join(kit.home, '.codex', 'rules', 'team.rules'))
  put(path.join(HERE, 'codex', 'rules', 'default.rules'), 'prefix_rule(pattern=["ls"], decision="allow")\n')
  toml(`[projects.${JSON.stringify(shop)}]\ntrust_level = "untrusted"\n`)
  trusted(false)
  const [cl2, cx2] = [await kit.start('claude', E4B, { cwd: repo, access: 'edits' }), await kit.start('codex', E4B, { cwd: shop, access: 'edits' })]
  ok(projects()[shop]?.hasTrustDialogAccepted !== true && projects()[repo]?.hasTrustDialogAccepted === true, 'a folder you no longer trust isn\'t trusted here either, and what you answered here stays', projects())
  ok(rules().join() === 'default.rules' && /trust_level = "untrusted"/.test(itsToml()) && !/"trusted"/.test(itsToml()), 'a rule you\'ve taken away, and a folder Codex isn\'t to trust: the same', [rules(), itsToml()])
  const [k1, k2] = [kit.started('claude').at(-1), kit.started('codex').at(-1)]
  ok(arg(k1, '--permission-mode') === 'acceptEdits' && arg(k2, '--sandbox') === 'workspace-write', 'and what you choose for one agent is what it does')
  toml('')
  await kit.close(cx2)
  const cx3 = await kit.start('codex', E4B, { cwd: shop })
  ok(!/projects/.test(itsToml()), 'a folder you\'ve said nothing about any more: nothing is said of it here', itsToml())

  // ---------- OpenCode ----------
  await kit.close(await kit.start('opencode', E4B, { cwd: shop }))
  const p = JSON.parse(kit.started('opencode').at(-1).env.OPENCODE_CONFIG_CONTENT).permission
  ok(p.read?.['*'] === 'ask' && p.read['*.env'] === 'deny' && p.external_directory === 'deny' && p.edit === 'ask', 'what you\'ve told OpenCode to ask about, it asks about; and what the project refuses is refused', p)
  ok(JSON.stringify(p.bash) === '{"*":"ask","git status*":"allow","npm publish*":"deny"}', 'the project can\'t allow anything', p.bash)
  const r = (access, yours, ...project) => { const x = opencodeRules(access, yours, project); return [x['*'], x.edit, x.bash, x.read].map((v) => (typeof v === 'string' || v === undefined ? v ?? '-' : JSON.stringify(v))).join(' ') }
  const table = [
    [r('ask', { '*': 'ask' }), 'ask ask ask -'],
    [r('edits', { '*': 'ask', edit: 'ask' }), 'ask allow ask -'],
    [r('full', { '*': 'ask', bash: 'ask', edit: { '*.md': 'deny' } }), '- {"*":"allow","*.md":"deny"} allow -'],
    [r('full', { bash: 'deny' }), '- allow deny -'],
    [r('ask', { '*': 'deny', read: 'allow', bash: { 'ls*': 'allow' } }), 'deny deny {"*":"deny","ls*":"allow"} allow'],
    [r('edits', {}, { edit: 'deny', '*': 'allow' }), '- deny ask -'],
    [r('edits', { bash: { 'rm *': 'deny' } }, { bash: { 'rm *': 'ask', 'git *': 'ask' } }), '- allow {"*":"ask","git *":"ask","rm *":"deny"} -'],
    [r('ask', { bash: 'deny' }, { bash: 'ask' }), '- ask deny -'],
    [r('ask', {}, { '*': 'ask', read: 'allow' }), 'ask ask ask -'],
    [r('ask', { '*': 'ask' }, { '*': 'ask', read: 'allow' }), 'ask ask ask -'],
    [r('ask', { '*': 'deny' }, { '*': 'ask', read: 'allow' }), 'deny deny deny -'],
    [r('ask', {}, { '*': 'deny' }, { '*': 'ask', read: 'allow' }), 'deny deny deny -'],
    [r('ask', { read: { '*': 'deny', 'a*': 'ask' } }, { read: 'ask' }), '- ask ask {"*":"deny","a*":"ask"}'],
    [r('ask', { read: { '*': 'deny', 'a*': 'allow' } }, { read: 'ask' }), '- ask ask {"*":"deny","a*":"ask"}'],
    [r('ask', { bash: 'ask' }, { '*': 'deny' }), 'deny deny deny -'],
    [r('ask', { 're*': 'deny' }, { read: 'ask' }), '- ask ask deny'],
  ]
  ok(table.every(([got, want]) => got === want), 'whichever way they\'re written, nothing refused or asked about is lost, and Full Access asks nothing', table.filter(([a, b]) => a !== b))
  ok(['webfetch', 'websearch'].every((t) => opencodeRules('full', { [t]: 'allow' })[t] === 'deny'), 'and nothing of it goes to the web')

  // ---------- Models that aren't marked ----------
  const unmarked = await kit.api('/agents/launch', { kind: 'opencode', cwd: shop, model: OSS, prompt: 'hi' }).catch((e) => e)
  const said = await kit.api(`/local-agents/check?kind=opencode&model=${OSS}`)
  ok(/hasn't shown it can work in OpenCode/.test(unmarked.message || '') && said.code === 'unmarked', 'a model not marked for an agent isn\'t started in it, whoever asks', [unmarked.message, said])

  // ---------- Not a request ----------
  const key = kit.key('claude')
  const port = Number(new URL(kit.started('claude').at(-1).env.ANTHROPIC_BASE_URL).port)
  const connections = new WeakSet()
  const send = (body, o = {}) => new Promise((resolve) => {
    const q = http.request({ host: '127.0.0.1', port, path: o.path || '/v1/messages', method: 'POST', headers: { authorization: `Bearer ${o.key || key}`, 'content-type': 'application/json', ...o.headers } }, (res) => { let t = ''; res.on('data', (b) => { t += b }); res.on('error', () => resolve({ status: 0, text: 'cut' })); res.on('end', () => resolve({ status: res.statusCode, text: t })) })
    q.on('error', (e) => resolve({ status: 0, text: e.code }))
    // (Turned down before all of it was sent: Node tells the connection's end to the connection alone, once
    // it has the answer.)
    q.on('socket', (x) => { if (!connections.has(x)) { connections.add(x); x.on('error', () => {}) } })
    if (o.part) q.write(body); else q.end(body)
    o.on?.(q)
  })
  const odd = ['null', '[]', '1', '"x"', '{}', '{"messages":{}}', '{"messages":[null]}', '{"messages":"x"}', '{"messages":[],"tools":{}}', '{"messages":[],"model":{}}', '{', '']
  const got = []
  for (const b of odd) got.push((await send(b)).status)
  for (const b of ['null', '{"input":[null]}', '{"input":{}}', '{}']) got.push((await send(b, { path: '/v1/responses', key: kit.key('codex') })).status)
  ok(got.every((s) => s === 400) && await alive(), 'anything that isn\'t a request, with a good key: turned down, and Bridge AI goes on', got)
  const title = (text) => JSON.stringify({ messages: [{ role: 'user', content: text }], output_config: { format: { schema: { properties: { title: {} } } } } })
  const began = Date.now()
  const long = send(title(`<session>${' '.repeat(400_000)}`))
  await sleep(50)
  await alive()
  const held = Date.now() - began
  const named = JSON.parse((await long).text).content[0].text
  ok(held < 1500 && /title/.test(named) && /Fix the till/.test((await send(title('x <session>\nfix the till\n</session> y'))).text), 'a name asked for with a very long text holds nothing else up', held)
  const open = []
  const some = Array.from({ length: 9 }, () => send('{"messages":[', { part: true, on: (q) => open.push(q) }))
  const first = await Promise.race(some)
  ok(first.status === 429, 'a few questions at a time for each key', first)
  const rest = await Promise.all(some)
  ok(rest.filter((x) => x.status === 408 || x.status === 0).length === 8, 'and one that never finishes arriving is let go', rest.map((x) => x.status))
  for (const q of open) q.destroy()
  const big = await send(`{"messages":["${'x'.repeat(17 * 1024 * 1024)}"]}`)
  ok(big.status === 413 || big.status === 0, 'nor is more than any model here reads kept', big.status)
  const none = await send('{"messages":[', { part: true, key: 'nope' })
  ok(none.status === 401 && await alive(), 'without a key it\'s turned down before it\'s read', none)
  // A program without a key that keeps opening connections and says nothing on any of them.
  let going = true
  let opened = 0
  const hold = () => { if (!going) return; const s = connect(port, '127.0.0.1', () => { opened++; s.write('POST /v1/messages HTTP/1.1\r\n') }); s.on('error', () => {}); s.on('close', () => setTimeout(hold, 20)); holding.add(s) }
  const holding = new Set()
  for (let i = 0; i < 800; i++) hold()
  await until(() => opened >= 800, 10000, 50)
  const through = []
  for (let i = 0; i < 12; i++) { through.push((await send('null')).status); await sleep(100) }
  going = false
  for (const s of holding) s.destroy()
  // (One may be lost in the rush: agents ask again.)
  ok(through.filter((x) => x === 400).length >= 9, 'nor can it keep an agent out by taking every connection', through)
  const quiet = await new Promise((resolve) => { const s = connect(port, '127.0.0.1'); const t0 = Date.now(); s.on('error', () => {}); s.on('close', () => resolve(Date.now() - t0)) })
  ok(quiet < 9000, 'and a connection that shows no key is closed', quiet)
  // What's asked for at once, together: three of the largest are more than is kept.
  const large = `[${'{},'.repeat(5 * 1024 * 1024)}{}]`
  const three = await Promise.all([1, 2, 3].map(() => send(`{"messages":${large}}`)))
  ok(three.some((x) => x.status !== 400) && (await send('null')).status === 400 && await alive(), 'the largest requests are turned down when there are too many at once, and it goes on', three.map((x) => x.status))
  await kit.send(cl2, 'still there')
  ok(kit.asked().at(-1).said === 'still there', 'and the agent whose key it was goes on')

  // ---------- llama-server's own address ----------
  const host = () => kit.lines(path.join(kit.data, 'llama.log')).filter((l) => l.launch).at(-1)?.host || ''
  if (IS_WIN) skip('llama-server on a socket', 'Windows: a port') 
  else ok(host().endsWith('.sock') && (fs.statSync(path.dirname(host())).mode & 0o77) === 0, 'llama-server listens in a folder only you can open, on no port', host())
  // Bridge AI's server killed outright: llama-server doesn't end by itself.
  const orphan = () => { const l = kit.lines(path.join(kit.data, 'llama.log')).filter((x) => x.launch).at(-1); return l?.pid }
  const isUp = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }
  await kit.send(cl2, 'loaded now')
  const old = orphan()
  const oldAt = host()
  let still = null
  await kit.crash(async () => { await sleep(800); still = isUp(old) }, { keep: 'all' })
  ok(still === true && await until(() => !isUp(old) && (IS_WIN || !fs.existsSync(path.dirname(oldAt))), 15000) && !kit.read(path.join(kit.data, 'models', 'llm', 'running.json')).includes(`"pid":${old},`), 'a model left loaded when Bridge AI stopped is let go as it starts again', [old, still, isUp(old)])
  // Where it has to be a port: only the one started here is believed.
  const run = (more) => {
    const code = `const l = await import(${server('llm.js')}); const out = await l.use(async ({ url, key, at, fetch }) => { const x = await fetch(url + '/props', { headers: { authorization: 'Bearer ' + key } }); return { port: at.port, status: x.status } }, '${E4B}').catch((e) => ({ why: e.message, code: e.code })); await l.stop(); console.log(JSON.stringify(out))`
    const x = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 40000, env: { ...process.env, HOME: kit.home, BRIDGE_HOME: kit.data, BRIDGE_LLM_MODELS: path.join(kit.data, 'catalog.json'), BRIDGE_MACHINE: JSON.stringify({ memGB: 25.8, freeMB: 312000, freeMemGB: 20 }), BRIDGE_LLAMA_SERVER: path.join(TEST, 'stand-ins', 'llama-server.mjs'), BRIDGE_LLAMA_PORT: '1', ...more } })
    try { return JSON.parse(x.stdout.trim().split('\n').at(-1)) } catch { return { out: x.stdout, err: x.stderr } }
  }
  const heard = path.join(kit.home, 'taken.log')
  const fine = run({})
  const taken = run({ BRIDGE_LLAMA_FAIL: 'taken', BRIDGE_LLAMA_TAKEN: heard })
  ok(fine.port > 0 && fine.status === 200, 'on a port, where there are no sockets, it\'s used once it\'s seen to be the one that listens there', fine)
  ok(taken.code === 'taken' && /Another program took the address/.test(taken.why) && !/props/.test(kit.read(heard)) && /health/.test(kit.read(heard)), 'another program that took it first is asked nothing more, and that\'s said', [taken, kit.read(heard)])
  const net = '  TCP    127.0.0.1:5001   0.0.0.0:0   ABHÖREN   77\r\n  TCP    127.0.0.1:5001   127.0.0.1:60000   HERGESTELLT   88\r\n  TCP    127.0.0.1:50011   0.0.0.0:0   ABHÖREN   99\r\n'
  ok(listenersIn(net, 5001, true).join() === '77' && listenersIn('p12\nf3\np13\n', 1, false).join() === '12,13', 'as Windows and macOS say who listens', listenersIn(net, 5001, true))

  // What a restart would cut short, as the app asks before it restarts the server by itself.
  const cuts = async () => (await kit.api('/system/busy')).jobs.localAgents
  const idle = await until(async () => (await cuts()) === 0, 10000)
  await kit.api(`/agents/${encodeURIComponent(cl2)}/prompt`, { text: 'write for 4 s' })
  ok(idle && await until(async () => (await cuts()) === 1, 10000, 100), 'one at work counts as something a restart of the server would cut short, as they end with it')
  await kit.rested(cl2)

  // ---------- What the Chief of Staff is told ----------
  const one = { paneId: 'w1:1', kind: 'claude', kindLabel: 'Claude Code', title: 'taxes', named: true, workspace: 'Home', status: 'blocked', asking: { title: 'Run rm secret-file?' }, accountId: 'claude-local', local: { model: OSS } }
  const words = () => ({ ask: 'PRIVATE-ASK', reply: 'PRIVATE-REPLY' })
  const told = snapshot({ agents: [one], words })
  const usual = snapshot({ agents: [{ ...one, accountId: 'claude-default', local: undefined }], words })
  ok(/taxes/.test(told) && /blocked/.test(told) && !/PRIVATE|secret-file/.test(told) && /PRIVATE-ASK/.test(usual) && /PRIVATE-REPLY/.test(usual), 'Talk tells the Chief of Staff its name and how it\'s doing, not what it was asked or said', told)
  // One that Home started goes by the first words it was asked, until you name it: launched as Home does.
  const secret = await kit.start('claude', E4B, { cwd: shop, prompt: 'My salary is 91000 and I want to resign', label: 'My salary is 91000 and I want to resign' })
  await kit.rested(secret)
  const fleetOne = () => kit.agent(secret)
  const unnamed = snapshot({ agents: [await fleetOne()], words, screen: secret })
  ok(!/salary|91000|resign|PRIVATE/.test(unnamed) && unnamed.includes(`[${secret}]`) && /Claude Code/.test(unnamed), 'nor the first words it was asked, which Home names it by', unnamed)
  await kit.api(`/tabs/${encodeURIComponent((await fleetOne()).tabId)}/rename`, { label: 'Letters' })
  await until(async () => (await fleetOne())?.named, 10000, 100)
  ok(/Letters/.test(snapshot({ agents: [await fleetOne()], words })), 'a name you give it is told', snapshot({ agents: [await fleetOne()], words }))
  const own = { paneId: 'w2:1', kind: 'chat', kindLabel: 'Bridge AI', title: 'My salary', tab: 'My salary', workspace: 'Chats', status: 'idle' }
  const chats = [E4B, 'ollama:llama3.2:3b', 'anthropic:claude-x'].map((model) => snapshot({ agents: [{ ...own, model }], words }))
  ok(chats.slice(0, 2).every((x) => !/salary|PRIVATE/.test(x)) && /PRIVATE-ASK/.test(chats[2]), 'a chat on a model on this computer is told of the same way', chats)

  // ---------- No account ----------
  const no = []
  for (const [path_, body, method] of [['login', {}], ['logout', {}], ['status', undefined], ['color', { color: 2 }], ['', undefined, 'DELETE'], ['', { label: 'x' }, 'PATCH']]) no.push(await kit.api(`/accounts/claude-local${path_ && `/${path_}`}`, body, method).then(() => 'done', (e) => e.message))
  ok(no.every((x) => /no account|No such account/i.test(x)) && /Restart it/.test(no[0]), 'there\'s nothing to sign in to for one of these, and no sign-in of yours can land in its folder', no)
  const s = signIns({ now: () => 1000, began: () => 1, transcript: () => ({ signIn: { ended: { at: 500, text: 'Please run /login' } } }), accounts: { supports: () => true, signedInAt: () => 0, noteSignedIn: () => {}, nameOf: () => 'x', colorOf: () => 1, check: async () => ({ signedIn: false }) } })
  const both = [{ paneId: 'a', kind: 'claude', sessionId: 's1', status: 'idle', accountId: 'claude-local' }, { paneId: 'b', kind: 'claude', sessionId: 's2', status: 'idle', accountId: 'claude-default' }]
  s.decorate(both)
  ok(!both[0].signIn && !!both[1].signIn, 'one whose key is no good isn\'t offered a sign-in, as one on an account is', both)
  const typed = []
  const cut = await promptSafe({ prompt: async (...a) => typed.push(a), agentGone: async () => false }, 'gone:1', 'my plan', { paneId: 'gone:1', kind: 'claude', accountId: 'claude-local' }).catch((e) => e)
  ok(cut.code === 'agent_gone' && /has to be started again/.test(cut.message) && !typed.length, 'a message to one with no way to the model isn\'t typed in: it says to restart it', cut.message)
  const view = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', `const l = await import(${server('localagents.js')}); const a = { paneId: 'x', accountId: 'claude-local', model: '${E4B}' }; console.log(JSON.stringify([a, { ...a, gone: true }, { ...a, reopening: true }].map((x) => l.view(x).problem?.code || null)))`], { encoding: 'utf8', env: { ...process.env, HOME: kit.home, BRIDGE_HOME: kit.data } }).trim().split('\n').at(-1))
  ok(view.join() === 'restart,,', 'which its page says, with Restart', view)
  await kit.close(cl2)
  await kit.close(cx3)
  await until(async () => !(await kit.api('/fleet')).agents.length, 8000)
} catch (e) {
  ok(false, 'the suite ran to its end', `${e.stack?.slice(0, 900)}\n${kit.log().slice(-1500)}`)
} finally { kit.stop() }
const st = done()
process.exit(st.fail ? 1 : 0)
