// What Bridge AI's own calls to a model send, and no more. No browser, no model: a stand-in claude that
// notes how it was run, and stand-ins for the APIs.
//   A job of its own through Claude Code (a meeting's notes): no tools, MCP servers or skills, its
//   instructions in place of Claude Code's; a chat keeps all of it; a Claude Code too old for a flag is
//   asked as before, once and from then on; its answer and what it took are read the same.
//   What's only to be asked with its tools off (Insights' report) isn't asked with them on by one too old
//   to turn them off: it fails, and says so.
//   A chat's or a bot's steps through Anthropic's API: the end of each marked for the prompt cache;
//   Computer Use's as they were; one without tools not marked.
//   The nightly tidy: a pair a model has said doesn't contradict isn't asked about again until one of
//   its notes changes.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { checks, OUT, ROOT } from '../lib/harness.mjs'

const { ok, skip, done } = checks('lean-runs')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: ${String(e.stack || e.message).split('\n').slice(0, 4).join(' | ')}`) } }
const dir = path.join(OUT, `lean-runs-${process.pid}`)
fs.rmSync(dir, { recursive: true, force: true })
const [home, data, bin] = ['home', 'data', 'bin'].map((x) => { const p = path.join(dir, x); fs.mkdirSync(p, { recursive: true }); return p })
const ran = path.join(dir, 'ran.jsonl')
const old = path.join(dir, 'old') // there: a claude from before --system-prompt
fs.writeFileSync(path.join(bin, 'claude.cjs'), `const fs = require('node:fs'); const a = process.argv.slice(2)
if (a[0] === '--version') { console.log('2.1.354 (Claude Code)'); process.exit(0) }
if (!a.includes('-p')) process.exit(0)
fs.appendFileSync(${JSON.stringify(ran)}, JSON.stringify(a) + '\\n')
if (fs.existsSync(${JSON.stringify(old)}) && a.includes('--system-prompt')) { console.error("error: unknown option '--system-prompt'"); process.exit(1) }
console.log(JSON.stringify({ type: 'result', result: 'Fine.', session_id: 'aaaaaaaa-0000-4000-8000-000000000001', usage: { input_tokens: 500, output_tokens: 20 }, modelUsage: { 'claude-opus-5-5': { inputTokens: 500, outputTokens: 20 } } }))`)
fs.writeFileSync(path.join(bin, 'claude'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(bin, 'claude.cjs')}" "$@"\n`, { mode: 0o755 })
const got = []
const api = http.createServer((q, r) => { let b = ''; q.on('data', (d) => { b += d }); q.on('end', () => { got.push(JSON.parse(b)); r.setHeader('content-type', 'application/json'); r.end(JSON.stringify({ model: 'claude-opus-5-5', content: [{ type: 'text', text: 'ok' }], usage: { input_tokens: 1, output_tokens: 1 } })) }) })
await new Promise((go) => api.listen(0, '127.0.0.1', go))
Object.assign(process.env, { HOME: home, USERPROFILE: home, BRIDGE_HOME: data, BRIDGE_PATH: [bin, '/usr/bin', '/bin'].join(path.delimiter), BRIDGE_ANTHROPIC_URL: `http://127.0.0.1:${api.address().port}`, ANTHROPIC_API_KEY: 'sk-ant-test' })
const load = (f) => import(pathToFileURL(path.join(ROOT, 'server', f)).href)
const runs = () => (fs.existsSync(ran) ? fs.readFileSync(ran, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
const after = (a, f) => a[a.indexOf(f) + 1]

if (process.platform === 'win32') skip('a stand-in claude for a shell: not on Windows')
else await part('through Claude Code', async () => {
  const models = await load('chatmodels.js')
  const system = 'You write a meeting\'s notes.\nAnswer in Markdown.'
  const r = await models.reply('cli:claude', [{ role: 'user', text: 'The transcript: hello.' }], { system, feature: 'meetings' })
  const [a] = runs()
  ok(r.text === 'Fine.' && r.usage?.in === 500, 'a job is answered, with what it took', r)
  ok(after(a, '--tools') === '' && a.includes('--strict-mcp-config') && a.includes('--disable-slash-commands') && after(a, '--system-prompt') === system, 'with no tools, MCP servers or skills, and its own instructions as such', a)
  ok(/The transcript: hello\./.test(after(a, '-p')) && !after(a, '-p').includes('You write a meeting'), 'said once, not in what\'s asked too', after(a, '-p'))
  await models.reply('cli:claude', [{ role: 'user', text: 'Hi' }], { system, feature: 'chat' })
  const chat = runs().at(-1)
  ok(!chat.includes('--tools') && !chat.includes('--system-prompt') && !chat.includes('--disable-slash-commands') && after(chat, '-p').startsWith(system), 'a chat keeps Claude Code\'s tools and all', chat)
  fs.writeFileSync(old, '')
  const n = runs().length
  const o = await models.reply('cli:claude', [{ role: 'user', text: 'Again' }], { system, feature: 'meetings' })
  const two = runs().slice(n)
  ok(o.text === 'Fine.' && two.length === 2 && !two[1].includes('--system-prompt') && after(two[1], '-p').startsWith(system), 'one too old for a flag is asked as before, its instructions with it', two)
  await models.reply('cli:claude', [{ role: 'user', text: 'And again' }], { system, feature: 'mail' })
  ok(runs().length === n + 3, 'and from then on, at once')
  await models.reply('cli:claude', [{ role: 'user', text: 'Place these' }], { system, feature: 'meetings', noTools: true })
  ok(after(runs().at(-1), '--tools') === '' && runs().at(-1).includes('--strict-mcp-config'), 'what must have no tools still has none', runs().at(-1))
  // Insights' report: with its tools off, or not at all.
  const m = runs().length
  const no = await models.reply('cli:claude', [{ role: 'user', text: 'My conversations' }], { system, feature: 'insights', noTools: true, onlyLean: true }).then((x) => ({ text: x.text }), (e) => ({ code: e.code, says: e.message }))
  const asked = runs().slice(m)
  ok(no.code === 'tools' && !!no.says && asked.length <= 1 && asked.every((x) => after(x, '--tools') === ''), 'what\'s only to be asked with them off isn\'t asked again with them on', { no, asked })
  fs.rmSync(old)
  const yes = await models.reply('cli:claude', [{ role: 'user', text: 'My conversations' }], { system, feature: 'insights', noTools: true, onlyLean: true })
  ok(yes.text === 'Fine.' && after(runs().at(-1), '--tools') === '' && after(runs().at(-1), '--system-prompt') === system, 'and is, once Claude Code can turn them off', runs().at(-1))
})

await part('through Anthropic\'s API', async () => {
  const models = await load('chatmodels.js')
  const tools = [{ name: 'look', description: 'Look', parameters: { type: 'object', properties: {} } }]
  const steps = [{ role: 'user', text: 'What changed?' }, { role: 'assistant', text: '', calls: [{ id: 'c1', name: 'look', args: {} }] }, { role: 'tool', id: 'c1', name: 'look', text: 'A long file' }]
  const marks = (b) => b.messages.flatMap((m) => m.content.map((c) => !!c.cache_control))
  await models.reply('anthropic:claude-opus-5-5', steps, { system: 'S', tools, feature: 'chat' })
  ok(JSON.stringify(marks(got.at(-1))) === '[false,false,true]' && got.at(-1).messages.at(-1).content.at(-1).type === 'tool_result', 'a chat\'s steps: the end of what\'s sent is marked, and only it', got.at(-1).messages)
  await models.reply('anthropic:claude-opus-5-5', steps, { system: 'S', tools, feature: 'screen-pilot', cache: true })
  ok(!marks(got.at(-1)).includes(true) && got.at(-1).system[0].cache_control, 'Computer Use\'s: its instructions, as before', got.at(-1).system)
  await models.reply('anthropic:claude-opus-5-5', [{ role: 'user', text: 'Once' }], { system: 'S', feature: 'meetings' })
  ok(!marks(got.at(-1)).includes(true) && got.at(-1).system === 'S', 'a job asked once isn\'t marked: writing to the cache costs more')
})
api.close()
fs.rmSync(dir, { recursive: true, force: true })
done()
