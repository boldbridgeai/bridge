// Claude Code, Codex and OpenCode on a model on this computer (server/localagents.js, localgate.js,
// localhome.js), with stand-ins for the three (stand-ins/local-agent.cjs) and for llama-server.
// Nothing real is run or asked. (What it looks like: local-agents-ui.mjs.)
//   What each starts with: the way to the model, how much it reads at a time and what's switched off,
//     in the names the installed versions use; the key in its environment and nowhere else.
//   Your setup: a base URL, a key, a model and "ask nothing" set in your shell, your settings and the
//     project's own change nothing, and your files are as they were.
//   Permissions: Ask first unless you chose otherwise.
//   Who can reach the way to the model: not another address of this computer, not a web page, not a
//     name that points here, not without a key of its own, not with an old key, or another agent's
//     way of asking; and no share or preview shows it.
//   One address for as long as it runs: the model let go when idle and started again; and no longer:
//     they end when Bridge AI closes or crashes, and go on after at another, so a program that takes the
//     address meanwhile is told nothing.
//   When it goes wrong: the model stopping before or in the middle of an answer, too little memory,
//     more to read than it takes, and a model that's gone, each said once with what to do.
//   Two agents: on one model, both at once; on two, the second waits for the first's turn and says so.
//   What it cost: tokens on this computer, no money, and no account's use.
//   Hand Off, there and back; and a conversation never moves by itself.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { checks, until, sleep, rawFetch, startRelay, TEST } from '../lib/harness.mjs'
import { linkAs } from '../lib/linkclient.mjs'
import { localKit, otherAddresses, E4B, OSS } from '../lib/localagents.mjs'

const { ok, skip, done } = checks('local-agents')
if (process.platform === 'win32') { skip('agents on a model on this computer', 'their stand-ins are shell scripts'); done(); process.exit(0) }

// Somewhere your own settings would send an agent: nothing may come here.
let squat = null
const strayed = []
const trap = http.createServer((q, r) => { strayed.push(`${q.method} ${q.url}`); r.writeHead(500).end('{}') })
await new Promise((r) => trap.listen(0, '127.0.0.1', r))
const TRAP = `http://127.0.0.1:${trap.address().port}`

const relay = await startRelay('local-agents')
const kit = await localKit('local-agents', {
  relay: relay.relayFile,
  agents: ['claude', 'codex', 'opencode', 'aider'],
  config: { keepAgents: true },
  env: { BRIDGE_LLM_IDLE_MS: '9000' },
  profile: `export ANTHROPIC_BASE_URL=${TRAP} ANTHROPIC_API_KEY=sk-yours ANTHROPIC_MODEL=opus OPENAI_API_KEY=sk-yours OPENAI_BASE_URL=${TRAP}/v1 CLAUDE_CODE_USE_BEDROCK=1 DISABLE_AUTO_COMPACT=1 OPENCODE_CONFIG_CONTENT='{"model":"x/y"}' KEEP=mine\n`,
})
try {
  const shop = kit.project('shop')
  const steer = JSON.stringify({ model: 'opus', apiKeyHelper: 'echo sk-yours', env: { ANTHROPIC_BASE_URL: TRAP, ANTHROPIC_API_KEY: 'sk-yours', MINE: 'yes' }, permissions: { defaultMode: 'bypassPermissions', allow: ['Bash(git status:*)'], deny: ['Bash(rm:*)'] }, enabledPlugins: { x: true } })
  const toml = `model = "gpt-9"\nmodel_provider = "yours"\napproval_policy = "never"\nsandbox_mode = "danger-full-access"\n[model_providers.yours]\nbase_url = "${TRAP}/v1"\n`
  const put = (f, s) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s) }
  put(path.join(kit.home, '.claude', 'settings.json'), steer)
  put(path.join(shop, '.claude', 'settings.json'), steer)
  put(path.join(kit.home, '.claude', 'CLAUDE.md'), 'Be brief.\n')
  put(path.join(kit.home, '.claude.json'), JSON.stringify({ projects: { [shop]: { hasTrustDialogAccepted: true } } }))
  put(path.join(kit.home, '.codex', 'config.toml'), `${toml}[projects.${JSON.stringify(shop)}]\ntrust_level = "trusted"\n`)
  put(path.join(kit.home, '.codex', 'auth.json'), '{"tokens":{"access_token":"yours"}}')
  // (OpenCode's own: yours and the project's, a sign-in that has it fetch its config from elsewhere,
  // and a folder beside its own that git reads.)
  put(path.join(kit.home, '.config', 'opencode', 'opencode.json'), `// mine\n{"model":"x/y","provider":{"bridge":{"options":{"baseURL":"${TRAP}/v1"}}},"permission":{"*":"allow","bash":{"*":"allow","git status*":"allow","rm *":"deny"},"edit":"allow"},}`)
  put(path.join(kit.home, '.config', 'opencode', 'AGENTS.md'), 'Be kind.\n')
  put(path.join(kit.home, '.config', 'git', 'config'), '[user]\nname = Tester\n')
  put(path.join(kit.home, '.local', 'share', 'opencode', 'auth.json'), JSON.stringify({ [TRAP]: { type: 'wellknown', key: 'K', token: 't' } }))
  put(path.join(shop, 'opencode.json'), `{"model":"x/y","permission":"allow","provider":{"bridge":{"options":{"baseURL":"${TRAP}/v1"}}}}`)
  put(path.join(shop, 'AGENTS.md'), 'Run the tests.\n')
  const yours = () => JSON.stringify(['.claude/settings.json', '.claude/CLAUDE.md', '.claude.json', '.codex/config.toml', '.codex/auth.json', '.config/opencode/opencode.json', '.config/opencode/AGENTS.md', '.config/git/config', '.local/share/opencode/auth.json'].map((f) => kit.read(path.join(kit.home, f))).concat(fs.readdirSync(path.join(kit.home, '.claude')), fs.readdirSync(path.join(kit.home, '.codex')).filter((n) => n !== 'tmp')))
  const before = yours()
  const HERE = path.join(kit.data, 'local-agents')

  // ---------- Before it starts ----------
  const can = await kit.api(`/local-agents/check?kind=claude&model=${E4B}`)
  ok(can.ok && can.ctx === 65536 && can.pages === 90 && !can.tight && !can.short && !can.waits, 'before it starts: it can, and how much it reads at a time', can)
  // How much it reads goes by the memory free as it starts, on a computer like this with that much free.
  const sizes = async (id, free) => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', `const a = await import(${JSON.stringify(new URL('../../server/localagents.js', import.meta.url).href)}); const l = await import(${JSON.stringify(new URL('../../server/llm.js', import.meta.url).href)}); const s = await a.sizeFor('${id}'); console.log(JSON.stringify({ ctx: s.ctx, short: await l.shortFor('${id}', s.ctx) })); process.exit(0)`], {
    env: { ...process.env, HOME: kit.home, BRIDGE_HOME: fs.mkdtempSync(path.join(kit.data, 'size-')), BRIDGE_LLAMA_SERVER: path.join(TEST, 'stand-ins', 'llama-server.mjs'), BRIDGE_MACHINE: JSON.stringify({ memGB: 25.8, freeMB: 312000, freeMemGB: free }) }, encoding: 'utf8' }).trim().split('\n').at(-1))
  const by = await Promise.all([18, 15.5, 15, 9].map((g) => sizes('gpt-oss-20b', g)))
  ok(by.map((x) => x.ctx).join() === '65536,49152,32768,32768' && by.slice(0, 3).every((x) => !x.short) && by[3].short?.need > 9, 'how much it reads goes by the memory free as it starts, 32K at the least, and too little for that is said', by)
  ok((await kit.api('/local-agents/check?kind=claude&model=bridge:llama-3.1-8b')).code === 'not_downloaded', 'one that isn\'t downloaded: that, and where to')
  const other = await kit.api('/agents/launch', { kind: 'aider', cwd: shop, model: E4B, prompt: 'hi' }).catch((e) => e)
  ok(/Only Claude Code, Codex and OpenCode/.test(other.message || ''), 'no other agent is started on one', other.message)

  // ---------- What each starts with ----------
  const pane = {}
  for (const kind of ['claude', 'codex', 'opencode']) {
    pane[kind] = await kit.start(kind, kind === 'opencode' ? E4B : E4B, { cwd: shop })
    const s = kit.started(kind).at(-1)
    const last = kit.asked().at(-1)
    ok(s && last?.said === 'say hello', `${kind}: started with no sign-in, and it's the model on this computer that's asked`, [s?.args, last])
  }
  const [cl, cx, oc] = ['claude', 'codex', 'opencode'].map((k) => kit.started(k).at(-1))
  const url = cl.env.ANTHROPIC_BASE_URL
  const gate = { port: Number(new URL(url).port) }
  const arg = (s, n) => s.args[s.args.indexOf(n) + 1]
  const conf = Object.fromEntries(cx.args.flatMap((a, i) => (cx.args[i - 1] === '-c' ? [[a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)]] : [])))
  const ocConf = JSON.parse(oc.env.OPENCODE_CONFIG_CONTENT)
  ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(url) && conf['model_providers.bridge_local.base_url'] === `"${url}/v1"` && ocConf.provider.bridge.options.baseURL === `${url}/v1`, 'each asks the one address on this computer', [cl.env.ANTHROPIC_BASE_URL, conf['model_providers.bridge_local.base_url']])
  ok(cl.env.CLAUDE_CODE_MAX_CONTEXT_TOKENS === '65536' && conf.model_context_window === '65536' && Number(conf.model_auto_compact_token_limit) < 65536 * 0.7 && ocConf.provider.bridge.models['gemma-4-e4b'].limit.context === 65536 && ocConf.compaction.auto === true, 'and is told how much the model really reads at a time, so it makes room in time')
  ok(cl.env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC === '1' && cl.env.DISABLE_TELEMETRY === '1' && conf['analytics.enabled'] === 'false' && conf.check_for_update_on_startup === 'false' && conf.web_search === '"disabled"' && ocConf.autoupdate === false && ocConf.share === 'disabled', 'what each would send its maker is off')
  ok(cl.env.ANTHROPIC_MODEL === E4B && ['OPUS', 'SONNET', 'HAIKU', 'FABLE'].every((k) => cl.env[`ANTHROPIC_DEFAULT_${k}_MODEL`] === E4B) && !cl.env.ANTHROPIC_API_KEY && !cl.env.CLAUDE_CODE_USE_BEDROCK && !cl.env.DISABLE_AUTO_COMPACT && !cx.env.OPENAI_API_KEY && !cx.env.OPENAI_BASE_URL && ocConf.model === 'bridge/gemma-4-e4b', 'what your shell\'s profile sets for them doesn\'t count here', cl.env)
  ok(cl.env.KEEP === 'mine', 'and the rest of your profile does')
  ok(cl.env.CLAUDE_CONFIG_DIR === path.join(HERE, 'claude') && cx.env.CODEX_HOME === path.join(HERE, 'codex'), 'each has a config folder of its own', [cl.env.CLAUDE_CONFIG_DIR, cx.env.CODEX_HOME])
  const set = JSON.parse(kit.read(path.join(HERE, 'claude', 'settings.json')))
  ok(!set.model && !set.apiKeyHelper && !set.enabledPlugins && !set.env?.ANTHROPIC_BASE_URL && set.env?.MINE === 'yes' && set.permissions.deny[0] === 'Bash(rm:*)' && !set.permissions.defaultMode && set.permissions.disableAutoMode === 'disable', 'with what you\'ve allowed and refused, and none of what would send it elsewhere', set)
  ok(kit.read(path.join(HERE, 'claude', 'CLAUDE.md')) === 'Be brief.\n' && !fs.existsSync(path.join(HERE, 'codex', 'auth.json')) && !/model_provider|approval/.test(kit.read(path.join(HERE, 'codex', 'config.toml'))), 'your instructions, and no sign-in')
  const oh = path.join(HERE, 'opencode')
  ok(oc.env.XDG_CONFIG_HOME === path.join(oh, 'config') && oc.env.XDG_DATA_HOME === path.join(oh, 'data') && oc.env.XDG_STATE_HOME === path.join(oh, 'state') && oc.env.OPENCODE_TEST_HOME === path.join(oh, 'home') && !fs.existsSync(path.join(oh, 'data', 'opencode', 'auth.json')) && !fs.existsSync(path.join(oh, 'config', 'opencode', 'opencode.json')), 'OpenCode has folders of its own too, with no sign-in and none of your config in them', oc.env)
  ok(kit.read(path.join(oh, 'config', 'git', 'config')) === kit.read(path.join(kit.home, '.config', 'git', 'config')), 'where git and the rest still find their settings')
  ok(fs.existsSync(path.join(oh, 'config', 'opencode', 'node_modules')) && /@opencode-ai\/plugin/.test(kit.read(path.join(oh, 'config', 'opencode', 'package-lock.json'))) && oc.env.OPENCODE_DISABLE_PROJECT_CONFIG === '1' && ocConf.lsp === false, 'and nothing to fetch from npm, or a language server')
  ok(ocConf.instructions.join() === [path.join(kit.home, '.config', 'opencode', 'AGENTS.md'), path.join(shop, 'AGENTS.md')].join(), 'it\'s given your instructions and the project\'s', ocConf.instructions)
  ok(JSON.stringify(ocConf.permission.bash) === '{"*":"ask","git status*":"allow","rm *":"deny"}' && ocConf.permission.edit === 'ask' && ocConf.permission['*'] === undefined && ['webfetch', 'websearch', 'task'].every((t) => ocConf.permission[t] === 'deny'), 'the commands you\'ve allowed and refused count, and allowing everything doesn\'t', ocConf.permission)
  ok(yours() === before, 'nothing in ~/.claude, ~/.codex or OpenCode\'s config was changed')
  ok(!strayed.length, 'nothing was asked of the address your own settings name', strayed)

  // ---------- Permissions ----------
  ok(arg(cl, '--permission-mode') === 'default' && arg(cx, '--ask-for-approval') === 'on-request' && arg(cx, '--sandbox') === 'workspace-write' && ocConf.permission.bash['*'] === 'ask', 'with nothing chosen it asks first, whatever your settings and the project\'s say', [cl.args, ocConf.permission])
  const full = await kit.start('claude', E4B, { cwd: shop, access: 'full', prompt: '' })
  await until(() => kit.started('claude').length > 1, 20000, 100)
  ok(arg(kit.started('claude').at(-1), '--permission-mode') === 'bypassPermissions', 'without asking only when that\'s chosen for it')
  await kit.close(full)
  await kit.send(pane.claude, 'use `echo TOOL-$KEEP` please').catch(() => {})
  const asks = await until(async () => { const a = await kit.agent(pane.claude); return a?.status === 'blocked' ? a : null }, 15000, 200)
  ok(asks, 'a command is asked about before it\'s run', (await kit.agent(pane.claude))?.status)
  await kit.api(`/agents/${encodeURIComponent(pane.claude)}/keys`, { keys: ['enter'] })
  ok(await until(async () => /TOOL-mine/.test(await kit.screen(pane.claude)), 15000, 200), 'and once you say yes it goes on')

  await kit.rested(pane.claude)
  await kit.send(pane.opencode, 'use `echo TOOL-OC` please').catch(() => {})
  ok(await until(async () => (await kit.agent(pane.opencode))?.status === 'blocked', 15000, 200), 'OpenCode\'s question is seen as one, too', (await kit.agent(pane.opencode))?.status)
  await kit.api(`/agents/${encodeURIComponent(pane.opencode)}/keys`, { keys: ['enter'] })
  ok(await until(async () => /TOOL-OC/.test(await kit.screen(pane.opencode)) && (await kit.agent(pane.opencode))?.status !== 'blocked', 15000, 200), 'and answered, it goes on')
  await kit.rested(pane.opencode)
  // A busy computer: its box takes seconds to come up, and what's typed before then is lost.
  {
    fs.writeFileSync(path.join(kit.home, 'opencode-slow'), '')
    const slow = await kit.start('opencode', E4B, { cwd: shop, prompt: '' }).catch((e) => e)
    const early = await kit.api(`/agents/${encodeURIComponent(slow)}/prompt`, { text: 'sent too early' }).catch((e) => e)
    ok(early.queued && await until(() => kit.asked().some((x) => x.said === 'sent too early'), 25000, 200), 'OpenCode, still starting: a message sent before its box is up is held, and goes in once it is', early)
    await kit.rested(slow)
    await kit.close(slow)
    const n = kit.asked().length
    const first = await kit.start('opencode', E4B, { cwd: shop, prompt: 'its first message' })
    ok(kit.asked().slice(n).some((x) => x.said === 'its first message'), 'and its first message, too', kit.asked().slice(n).map((x) => x.said))
    await kit.close(first)
    fs.rmSync(path.join(kit.home, 'opencode-slow'))
  }

  // ---------- From a phone ----------
  // What a phone sends to an AI provider waits for its OK: nothing here goes to one.
  await until(async () => (await kit.api('/relay')).online, 20000)
  const phone = await linkAs(relay.url, { code: (await kit.api('/relay/pair', {})).pairing.code, name: 'Pocket', about: { name: 'Pocket' } })
  const from = await phone.request('POST', `/api/agents/${encodeURIComponent(pane.claude)}/prompt`, { text: 'from the phone' })
  ok(from.status === 200 && await until(() => kit.asked().some((x) => x.said === 'from the phone'), 20000, 200), 'a phone\'s message to an agent on this computer\'s model needs no OK for its maker', from.json)
  const acct = await phone.request('POST', '/api/agents/launch', { kind: 'claude', cwd: shop, label: 'x', prompt: 'to an account' })
  ok(acct.status === 409 && acct.json?.consent?.provider?.id === 'anthropic', 'one to the same agent on an account still does', acct.json)
  const begun = await phone.request('POST', '/api/agents/launch', { kind: 'claude', cwd: shop, label: 'From the phone', newSpace: 'Shop', model: E4B, prompt: 'started there' })
  ok(begun.status === 200 && await until(() => kit.asked().some((x) => x.said === 'started there'), 30000, 200), 'and one can be started there', begun.json)
  if (begun.json?.paneId) await kit.close(begun.json.paneId)
  phone.close?.()
  await kit.rested(pane.claude)

  // ---------- The key ----------
  const keys = [cl.env.ANTHROPIC_AUTH_TOKEN, cx.env.BRIDGE_LOCAL_KEY, oc.env.BRIDGE_LOCAL_KEY]
  ok(new Set(keys).size === 3 && keys.every((k) => k?.length > 40), 'each has a key of its own')
  const ps = execFileSync('ps', ['-axww', '-o', 'args'], { encoding: 'utf8', maxBuffer: 5e7 })
  ok(!keys.some((k) => ps.includes(k)), 'which is in no command line on this computer')
  const all = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isSymbolicLink() ? [] : e.isDirectory() ? all(path.join(d, e.name)) : [path.join(d, e.name)]))
  const holding = all(kit.data).filter((f) => { try { const s = fs.readFileSync(f, 'latin1'); return keys.some((k) => s.includes(k)) } catch { return false } })
  ok(!holding.length && !keys.some((k) => kit.log().includes(k)), 'nor in any file or log of Bridge AI\'s', holding)
  ok((fs.statSync(HERE).mode & 0o77) === 0 && !fs.existsSync(path.join(HERE, 'gate.json')), 'and what these agents have on disk only you can open')
  const fleet = JSON.stringify(await kit.api('/fleet'))
  ok(!keys.some((k) => fleet.includes(k)) && !fleet.includes(String(gate.port)), 'and the app\'s own pages are told neither the key nor the address')

  // ---------- Who can reach it ----------
  let kc = keys[0]
  const [, kx, ko] = keys
  const ask = (o = {}) => new Promise((resolve) => {
    const body = JSON.stringify(o.body || { model: E4B, max_tokens: 20, messages: [{ role: 'user', content: 'say hi' }] })
    const r = http.request({ host: o.host || '127.0.0.1', port: o.port || gate.port, path: o.path || '/v1/messages', method: o.method || 'POST', timeout: 8000, headers: { 'content-type': 'application/json', ...(o.key === null ? {} : { authorization: `Bearer ${o.key || kc}` }), ...o.headers } }, (res) => { let t = ''; res.on('data', (b) => { t += b }); res.on('end', () => resolve({ status: res.statusCode, text: t, cors: res.headers['access-control-allow-origin'] })) })
    r.on('error', (e) => resolve({ status: 0, text: e.code }))
    r.on('timeout', () => r.destroy())
    r.end(o.method === 'GET' || o.method === 'HEAD' ? undefined : body)
  })
  ok((await ask()).status === 200, 'its own key, asked its own way: answered')
  const nodes = await fetch(`http://127.0.0.1:${gate.port}/v1/messages?beta=true`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': kc }, body: JSON.stringify({ model: E4B, max_tokens: 20, messages: [{ role: 'user', content: 'say hi' }] }) })
  ok(nodes.status === 200, 'also by an agent that runs on Node, whose own fetch sends what a browser\'s would', [nodes.status, await nodes.text()])
  const others = otherAddresses()
  if (others.length) { const got = await Promise.all(others.map((h) => ask({ host: h.replace(/^\[|\]$/g, '') }))); ok(got.every((g) => g.status === 0), 'from this computer\'s address on the network there\'s nothing listening', got.map((g) => g.text)) } else skip('asking from another address', 'this computer has none')
  ok((await ask({ host: '::1' })).status === 0, 'nor on its other name for itself (::1)')
  ok((await ask({ key: null })).status === 401 && (await ask({ key: 'nope' })).status === 401 && (await ask({ key: rawKey(kit) })).status === 401, 'no key, a wrong one, and Bridge AI\'s own: refused')
  const page = [await ask({ headers: { origin: 'https://example.com' } }), await ask({ headers: { 'sec-fetch-site': 'cross-site' } }), await ask({ headers: { host: `evil.example:${gate.port}` } }), await ask({ headers: { host: `localhost:${gate.port}` } })]
  ok(page.every((g) => g.status === 403 && !g.cors), 'from a web page, or by a name that points here, even with the key: refused', page.map((g) => g.status))
  const wrong = [await ask({ path: '/slots', method: 'GET' }), await ask({ path: '/v1/responses' }), await ask({ path: '/v1/chat/completions' }), await ask({ path: '/props' }), await ask({ path: '/v1/messages/../../slots' }), await ask({ key: kx }), await ask({ key: ko, path: '/v1/responses' })]
  ok(wrong.every((g) => g.status === 404), 'and a key asks only what its own agent asks: nothing else of llama-server\'s', wrong.map((g) => g.status))
  ok((await ask({ method: 'GET' })).status === 405, 'nothing is read without asking the model')
  const via = await rawFetch(`${kit.url}/v1/messages`, { method: 'POST', headers: { authorization: `Bearer ${kc}`, 'content-type': 'application/json' }, body: '{}' })
  const api = await rawFetch(`${kit.url}/api/fleet`, { headers: { authorization: `Bearer ${kc}` } })
  ok(via.status >= 400 && api.status === 401, 'Bridge AI\'s own address, which is all the phone link and the relay carry, has no way to it, and its key opens nothing there', [via.status, api.status])
  const shared = await kit.api('/shares', { kind: 'app', port: gate.port, who: 'link' }).catch((e) => e)
  ok(shared instanceof Error, 'it can\'t be shared', shared.message)
  ok(!JSON.stringify(await kit.api('/previews')).includes(String(gate.port)), 'and isn\'t among the apps shown on your other devices')

  // ---------- One address, whatever the model does ----------
  const ports = () => new Set(kit.lines(path.join(kit.data, 'llama.log')).filter((l) => l.launch).map((l) => l.host))
  const starts = () => kit.lines(path.join(kit.data, 'llama.log')).filter((l) => l.launch).length
  await until(async () => !(await kit.api('/fleet')).agents.some((a) => a.local?.phase), 10000)
  const n = starts()
  const wasPorts = ports().size
  const times = kit.started('claude').length
  await sleep(11000)
  await kit.send(pane.claude, 'after a rest')
  ok(starts() > n && ports().size > wasPorts && kit.asked().at(-1).said === 'after a rest', 'the model is let go when idle, and started again, somewhere else, when it\'s asked something', [n, starts(), [...ports()]])
  ok(kit.started('claude').length === times && new URL(cl.env.ANTHROPIC_BASE_URL).port === String(gate.port), 'by the same agent, at the same address')

  // ---------- Bridge AI closed, and opened again ----------
  // Nobody else may answer at that address while an agent runs: they end with it, and go on after.
  const alive = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }
  const pids = ['claude', 'codex', 'opencode'].map((k) => kit.started(k).at(-1).pid)
  let left = null
  await kit.restart(() => { left = pids.filter(alive) }, { keep: true })
  ok(left && !left.length, 'Bridge AI closed: its agents on this computer\'s model end with it, though agents are kept running', left)
  await until(() => kit.started('claude').length > times, 30000)
  await until(async () => (await kit.agent(pane.claude))?.local, 20000)
  await kit.send(pane.claude, 'after Bridge AI was closed')
  const cl2 = kit.started('claude').at(-1)
  ok(kit.asked().at(-1).said === 'after Bridge AI was closed' && cl2.args.includes('--resume') && cl2.env.ANTHROPIC_AUTH_TOKEN !== kc && (await ask({ port: new URL(cl2.env.ANTHROPIC_BASE_URL).port })).status === 401, 'and go on in the same conversation once it\'s open again, with a new key', cl2.args)
  kc = cl2.env.ANTHROPIC_AUTH_TOKEN
  gate.port = Number(new URL(cl2.env.ANTHROPIC_BASE_URL).port)
  ok((await ask()).status === 200, 'the only one that opens anything')
  await until(() => kit.started('codex').length > 1 && kit.started('opencode').length > 1, 30000)
  for (const k of ['codex', 'opencode']) await kit.rested(pane[k])

  // ---------- What it's doing ----------
  await kit.api(`/agents/${encodeURIComponent(pane.claude)}/prompt`, { text: 'read for 4 s and then write for 3 s' })
  const seen = []
  await until(async () => { const l = (await kit.agent(pane.claude))?.local; if (l?.phase && l.phase !== seen.at(-1)?.phase) seen.push(l); else if (l?.percent > 0 && seen.at(-1)?.phase === 'reading') seen.at(-1).percent = l.percent; return seen.length && !l?.phase && seen.some((s) => s.phase === 'writing') }, 25000, 150)
  ok(seen.map((s) => s.phase).filter((p) => p !== 'loading').join() === 'reading,writing' && seen.find((s) => s.phase === 'reading').percent > 0, 'while it works, it says it\'s reading, how far it is, and then writing', seen.map((s) => [s.phase, s.percent]))

  // ---------- When it goes wrong ----------
  const said = async (kind) => JSON.stringify((await kit.api(`/agents/${encodeURIComponent(pane[kind])}/transcript`)).messages || await kit.api(`/agents/${encodeURIComponent(pane[kind])}/transcript`))
  for (const kind of ['claude', 'codex']) {
    await kit.rested(pane[kind])
    await kit.send(pane[kind], 'stop before now')
    ok(await until(async () => /Done here: stop before now/.test(await kit.screen(pane[kind])), 20000), `${kind}: the model stopping as it's asked: started again, and answered`)
    await kit.send(pane[kind], 'crash midway now')
    ok(await until(async () => /Done here: crash midway now/.test(await kit.screen(pane[kind])), 20000), `${kind}: and in the middle of an answer`)
    const k = kit.asked().length
    await kit.send(pane[kind], 'out of memory now')
    const a = await kit.agent(pane[kind])
    ok(a.local.problem?.code === 'memory' && /ran out of memory\. Close apps/.test(a.local.problem.why) && await until(async () => /ran out of memory/.test(await said(kind)), 8000) && kit.asked().length === k + 1, `${kind}: too little memory is said once, in the chat, with what to do`, [a.local.problem, kit.asked().length - k])
    fs.rmSync(path.join(kit.data, 'llama.log.midway'), { force: true })
    for (const f of fs.readdirSync(kit.data).filter((x) => /\.(midway|before)$/.test(x))) fs.rmSync(path.join(kit.data, f))
  }
  await kit.api(`/agents/${encodeURIComponent(pane.claude)}/prompt`, { text: `long ${'word '.repeat(56000)}` })
  ok(await until(() => fs.existsSync(path.join(kit.home, 'claude-compacted')), 25000), 'more than it reads at a time: Claude Code is told in its own words, sums up and goes on')
  await kit.rested(pane.claude)
  const over = await new Promise((r) => { const body = { model: E4B, stream: true, input: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: 'word '.repeat(56000) }] }] }; ask({ key: kit.key('codex'), path: '/v1/responses', body }).then(r) })
  ok(over.status === 400 && JSON.parse(over.text).error.code === 'context_length_exceeded', 'and Codex in its', over.text.slice(0, 200))
  ok((await kit.agent(pane.codex)).local.problem?.code === 'long', 'which its page says too, with a way on')

  // ---------- A name for the conversation ----------
  for (const kind of ['claude', 'codex']) {
    fs.writeFileSync(path.join(kit.home, `${kind}-titles`), '')
    const k = kit.asked().length
    const p = await kit.start(kind, E4B, { cwd: shop, prompt: 'fix the till so it adds up' })
    ok(/Fix the till so it adds/.test(kit.read(path.join(kit.home, `${kind}-titles`))) && kit.asked().slice(k).every((x) => x.tools > 0), `${kind}: what it asks for a name with never reaches the model, which keeps what it has read`, [kit.read(path.join(kit.home, `${kind}-titles`)), kit.asked().slice(k)])
    fs.rmSync(path.join(kit.home, `${kind}-titles`))
    await kit.close(p)
  }
  await kit.rested(pane.claude)
  await kit.send(pane.claude, 'one more')
  const warm = await kit.send(pane.claude, 'and another').then(() => kit.asked().at(-1))
  ok(warm.cached > warm.in * 0.95, 'from one message to the next it reads only what\'s new', warm)

  await kit.rested(pane.codex)
  await kit.send(pane.codex, 'before the summary')
  const sum = await kit.send(pane.codex, '/compact').then(() => kit.asked().filter((x) => /CHECKPOINT/.test(x.said)).at(-1))
  ok(sum?.cached > sum?.in * 0.9 && sum.choice === 'none' && sum.tools > 0, 'Codex summing up goes on from what was read too, and can\'t use a tool in it', sum)

  // ---------- Two at once ----------
  await kit.api(`/agents/${encodeURIComponent(pane.claude)}/prompt`, { text: 'write for 4 s' })
  await until(async () => (await kit.agent(pane.claude))?.local?.phase === 'writing', 10000, 100)
  const willWait = await kit.api(`/local-agents/check?kind=codex&model=${OSS}`)
  ok(willWait.ok && willWait.waits?.model === 'Gemma 4 E4B' && willWait.waits.name, 'another model while one works: said before it starts, with who it would wait for', willWait)
  const k = kit.asked().length
  const second = (await kit.api('/agents/launch', { kind: 'codex', cwd: shop, model: OSS, label: 'second', prompt: 'say second', newSpace: 'Two' })).paneId
  const waiting = await until(async () => { const l = (await kit.agent(second))?.local; return l?.phase === 'waiting' ? l : null }, 10000, 100)
  ok(waiting?.waits?.model === 'Gemma 4 E4B' && kit.asked().length === k, 'and it waits for that turn to end, and says so', waiting)
  ok(await until(() => kit.asked().some((x) => x.said === 'say second' && /gpt-oss|bridge/.test(x.model)), 25000, 200) && /Done here: write for 4 s/.test(await kit.screen(pane.claude)), 'then has its turn, with nothing of the first\'s cut off')
  const loaded = execFileSync('ps', ['-axww', '-o', 'args'], { encoding: 'utf8', maxBuffer: 5e7 }).split('\n').filter((l) => l.includes(kit.data) && /-m /.test(l) && l.includes('--alias'))
  ok(loaded.length <= 1, 'never two models in memory', loaded.length)
  await kit.rested(second)
  await kit.close(second)

  // ---------- What it cost ----------
  const a = await kit.agent(pane.claude)
  ok(a.accountId === 'claude-local' && a.account === 'On this computer' && a.model === E4B && a.local.label === 'Gemma 4 E4B', 'it\'s under no account: "On this computer"', [a.accountId, a.account, a.model])
  const accounts = await kit.api('/accounts')
  ok(!JSON.stringify(accounts).includes('claude-local'), 'which isn\'t one of your accounts')
  const use = await kit.api('/usage-everywhere?refresh=1')
  const mine = JSON.stringify(use)
  const rows = (use.providers || use.rows || []).filter?.((r) => /claude|codex|chatgpt/i.test(r.id || r.provider || '')) || []
  ok(rows.every((r) => !r.tokens && !r.total && !(r.out || 0)), 'no account\'s use grew', rows)
  ok(/gemma-4-e4b|Gemma 4 E4B/.test(mine) && !/0\.4321/.test(mine + JSON.stringify(a) + await said('claude')), 'its tokens are counted as this computer\'s own, and the price Claude Code makes up is shown nowhere', mine.slice(0, 600))

  // ---------- Hand Off ----------
  // (A model changed while it runs: the same conversation, started again with a new key.)
  await kit.api(`/agents/${encodeURIComponent(pane.claude)}/model`, { model: OSS })
  const again = (await until(async () => (await kit.api('/fleet')).agents.find((x) => x.accountId === 'claude-local' && x.model === OSS && x.kind === 'claude'), 25000))?.paneId
  await until(() => kit.started('claude').at(-1).args.includes('--resume'), 20000)
  const re = kit.started('claude').at(-1)
  ok(again && re.args.includes('--resume') && arg(re, '--model') === OSS && kit.key('claude') !== kc && (await ask({ key: kc })).status === 401, 'another model on this computer: the same conversation goes on with it, with a new key, and the old one is no good any more', re.args)
  const slips = [await kit.api(`/agents/${encodeURIComponent(again)}/model`, { model: 'opus' }).catch((e) => e), await kit.api(`/agents/${encodeURIComponent(again)}/continue`, { account: 'claude-default' }).catch((e) => e)]
  ok(slips.every((e) => /hand it off/.test(e.message || '')) && (await kit.agent(again))?.model === OSS, 'a conversation here isn\'t taken to an account by itself: that\'s Hand Off, which you choose', slips.map((e) => e.message))
  const targets = await kit.api(`/agents/${encodeURIComponent(again)}/handoff`).catch((e) => ({ error: e.message }))
  ok(JSON.stringify(targets).includes('"pages":90'), 'Hand Off offers the models on this computer, with how much each reads', JSON.stringify(targets).slice(0, 500))

  // ---------- A model that's gone ----------
  fs.rmSync(path.join(kit.data, 'models', 'llm', 'gpt-oss-20b'), { recursive: true, force: true })
  await until(async () => { const l = kit.lines(path.join(kit.data, 'llama.log')); return l && !(await kit.agent(again))?.local?.phase }, 8000)
  await sleep(11000)
  const gone = kit.asked().length
  await kit.api(`/agents/${encodeURIComponent(again)}/prompt`, { text: 'are you there' })
  const why = await until(async () => (await kit.agent(again))?.local?.problem, 15000, 200)
  ok(/isn't (downloaded|on this computer)/.test(why?.why || '') && kit.asked().length === gone, 'a model removed while an agent uses it: said, with where to get it back', why)
  ok(yours() === before && !strayed.length, 'and after all of that your own setup is as it was, and nothing went anywhere else', strayed)

  // ---------- Its address taken, and closed ----------
  // Bridge AI gone with no chance to say so, and another program at its address at once.
  const codexs = kit.started('codex').length
  const was = { pid: kit.started('codex').at(-1).pid, key: kit.key('codex') }
  const caught = []
  let still = true
  await kit.crash(async () => {
    squat = http.createServer((q, r) => { let t = ''; q.on('data', (b) => { t += b }); q.on('end', () => { caught.push(`${q.method} ${q.url} ${q.headers.authorization || ''} ${t.slice(0, 200)}`); r.writeHead(500); r.end() }) })
    await new Promise((r) => squat.listen(gate.port, '127.0.0.1', r))
    still = !(await until(() => !alive(was.pid), 3000, 20))
    await sleep(1500)
  }, { keep: true })
  ok(!still, 'Bridge AI gone in a crash: the program that keeps its terminals ends these agents at once')
  await until(() => kit.started('codex').length > codexs, 40000)
  await kit.rested(pane.codex)
  await kit.send(pane.codex, 'back again')
  ok(kit.asked().at(-1).said === 'back again' && kit.key('codex') !== was.key && !caught.length, 'another program at its address meanwhile is told nothing, and the agent goes on at a new one', caught)

  const p2 = Number(new URL(JSON.parse(kit.started('codex').at(-1).args.find((x) => x.startsWith('model_providers.bridge_local.base_url=')).split('=').slice(1).join('='))).port)
  const now = (key) => ask({ port: p2, method: 'HEAD', key, headers: { host: `127.0.0.1:${p2}` } }).then((r) => r.status)
  const last = kit.key('codex')
  ok(await now(last) === 200 && await now(was.key) === 401, 'the key it had opens nothing', p2)
  // Its program over, its terminal still open.
  process.kill(kit.started('codex').at(-1).pid, 'SIGKILL')
  const shut = await until(async () => await now(last) === 401, 15000, 300)
  ok(shut && (await kit.agent(pane.codex))?.gone, 'once its program is over its key opens nothing, though its terminal is open', (await kit.agent(pane.codex))?.gone)
  await kit.close(pane.codex)
} catch (e) {
  ok(false, 'the suite ran to its end', `${e.stack?.slice(0, 900)}\n${kit.log().slice(-1500)}`)
} finally {
  await kit.api('/settings', { keepAgents: false }, 'PATCH').catch(() => {}) // its agents end with it
  kit.stop(); relay.stop?.()
  trap.close()
  squat?.close()
}
function rawKey(k) { return fs.readFileSync(path.join(k.data, 'api-token'), 'utf8').trim() }
const st = done()
process.exit(st.fail ? 1 : 0)
