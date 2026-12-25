// Usage counts, on unless you turn them off (server/counts.js, shared/telemetry-schema.json), with
// the project's endpoint stood in for on this computer. The list: every name the code counts is on
// it, and so is every kind of agent; counts go in ranges; weeks are ISO weeks. Not offered with no
// endpoint, nor with DO_NOT_TRACK=1. On as it starts, but nothing goes before the card that says so
// has been on screen; that card shows after setup, short, with OK keeping them on and Details going
// to Settings' Privacy, what's sent and the switches that turn each off (on a phone too).
// A server no window looks at says so in its log as it starts, and sends once a day has passed (not
// where a window has opened, nor with usage stats off by choice or BRIDGE_TELEMETRY=0). 3.22.1's No
// thanks beside Bridge AI's relay, kept in a browser, is saved as usage counts off as that window opens.
// Turned off: agents started, errors and tasks count for
// nothing, nothing is written down and nothing is sent, and what would be sent is a week with no
// counts. On: they're counted, What would be sent shows the week so far, and once the week is over
// the report that goes is exactly that, with nothing personal in it (no name, path, folder, user or
// computer name, no ID: its nonce is new each week), kept in telemetry/sent. The endpoint saying
// stop turns sharing off and says why; turning it off forgets what wasn't sent. In the app, Settings ›
// About & Updates: nothing with no endpoint, a line with DO_NOT_TRACK, and the switch off with What
// would be sent, then on.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { ROOT, TEST, startKit, checks, until, browser, page, shot, freePort } from '../lib/harness.mjs'

const { ok, done } = checks('usage-counts')
const SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'shared', 'telemetry-schema.json'), 'utf8'))
const NAMES = new Set(Object.keys(SCHEMA.counters))
const AREAS = Object.keys(SCHEMA.amounts).filter((k) => k.startsWith('time.area.')).map((k) => k.slice(10))

// ---------- The list ----------
{
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : /\.(m?js|jsx)$/.test(e.name) ? [path.join(d, e.name)] : []))
  const used = new Set()
  for (const f of [...walk(path.join(ROOT, 'server')), ...walk(path.join(ROOT, 'src')), ...walk(path.join(ROOT, 'shared'))]) {
    const text = fs.readFileSync(f, 'utf8')
    for (const m of text.matchAll(/counts\.(?:add|most)\(\s*(?:'([^']+)'|([^,)]+\?[^)]*))/g)) {
      if (m[1]) used.add(m[1])
      else for (const q of m[2].matchAll(/'([^']+)'/g)) used.add(q[1])
    }
    // A first-time milestone (counts.first('agent')), and AI Assist kept or dismissed (assistKept('studio', …), src/counts.js).
    for (const m of text.matchAll(/counts\.first\(\s*'([^']+)'/g)) used.add(`firsts.${m[1]}`)
    for (const m of text.matchAll(/assistKept\(\s*'([^']+)'/g)) { used.add(`assist.accepted.${m[1]}`); used.add(`assist.dismissed.${m[1]}`) }
  }
  // What the desktop app counts itself, through POST /api/counts/add: its menu in the menu bar (desktop/menubar.js).
  for (const m of fs.readFileSync(path.join(ROOT, 'desktop', 'menubar.js'), 'utf8').matchAll(/'(menuBar\.[A-Za-z]+)'/g)) used.add(m[1])
  const off = [...used].filter((n) => !NAMES.has(n))
  ok(used.size >= 10 && off.length === 0, 'every name the code counts is on the public list (shared/telemetry-schema.json)', { used: [...used], off })
  const { AGENTS, CHAT } = await import('../../server/agents.js')
  const kinds = [...AGENTS, CHAT].map((a) => a.kind)
  ok(kinds.every((k) => NAMES.has(`agents.started.${k}`)), 'and every kind of agent has its own counter (a new one is added to the list in public)', kinds.filter((k) => !NAMES.has(`agents.started.${k}`)))
  // Models: counted as their family on the list, never by name; how an answer was reached; what asked.
  const { familyOf, minuteRange } = await import('../../server/counts.js')
  const { FEATURES } = await import('../../server/usagelog.js')
  // (Not what an agent asks a model on this computer, localgate.js: that's kept here and never counted.)
  const families = [...Object.keys(SCHEMA.modelFamilies).filter((f) => f !== 'about'), 'other']
  const missing = [...families.flatMap((f) => [`models.${f}`, `agents.model.${f}`]), 'agents.model.default', ...['signin', 'key', 'cloud', 'local', 'builtin'].map((v) => `models.via.${v}`), ...[...FEATURES.filter((f) => f !== 'agents'), 'other'].map((f) => `ai.${f}`)].filter((n) => !NAMES.has(n))
  ok(missing.length === 0, 'every model family, way of reaching a model and part of Bridge AI that asks one has its counter on the list', missing)
  const fam = Object.fromEntries(['claude-opus-5-5', 'sonnet[1m]', 'gpt-5-codex', 'gpt-5.1', 'o4-mini', 'gemini-2.5-pro', 'gemini-3-flash', 'gemma-4-e2b', 'llama3.2', 'qwen2.5-coder:7b', 'acme-billing-tuned', ''].map((m) => [m, familyOf(m)]))
  ok(JSON.stringify(Object.values(fam)) === JSON.stringify(['claude-opus', 'claude-sonnet', 'codex', 'gpt-5', 'o-series', 'gemini-pro', 'gemini-flash', 'gemma', 'llama', 'qwen', 'other', 'other']), 'a model is counted as its family, and a name off the list (a model of your own) only as other', fam)
  ok(SCHEMA.dayTimeRanges.join() === '0,under 5 minutes,5-15 minutes,15-30 minutes,30-60 minutes,1-2 hours,2-4 hours,4-8 hours,8+ hours' && [0, 1, 14, 15, 59, 60, 239, 480].map(minuteRange).join() === '0,under 5 minutes,5-15 minutes,15-30 minutes,30-60 minutes,1-2 hours,2-4 hours,8+ hours', 'a day\'s time in use goes as a range of minutes, never the minutes')
  ok(SCHEMA.buckets.join() === '0,1,2-5,6-20,21-100,100+' && Object.keys(SCHEMA.report).join() === 'schema,week,app,channel,tester,rollout,os,osVersion,arch,chip,memory,cores,install,layout,runtime,phone,phones,computers,installAge,daysActive,recentWeeks,activeTime,openTime,features,agents,counts,amounts,totals,nonce' && kinds.filter((k) => k !== 'chat').every((k) => SCHEMA.agents.includes(k)) && SCHEMA.timeRanges.join() === '0,under 1 hour,1-5 hours,5-10 hours,10-20 hours,20-40 hours,40+ hours', 'the list says what a report has, field by field, and its ranges (counts, and time in use and open)')
}
process.env.BRIDGE_HOME = path.join(os.tmpdir(), `bridge-counts-rules-${process.pid}`)
const c = await import('../../server/counts.js')
ok([0, 1, 2, 5, 6, 20, 21, 100, 101, 5000].map(c.bucket).join() === '0,1,2-5,2-5,6-20,6-20,21-100,21-100,100+,100+', 'counts go in ranges: 0, 1, 2-5, 6-20, 21-100, 100+')
ok([0, 1, 59, 60, 299, 300, 599, 600, 1199, 1200, 2399, 2400, 9000].map(c.timeRange).join() === SCHEMA.timeRanges.flatMap((r, i) => (i ? [r, r] : [r])).join(), 'time goes in ranges: 0, under 1 hour, 1-5, 5-10, 10-20, 20-40, 40+ hours')
ok([0, 1, 99999, 1e5, 999999, 1e6, 9999999, 1e7, 99999999, 1e8, 999999999, 1e9, 5e10].map(c.tokenRange).join() === SCHEMA.tokenRanges.flatMap((r, i) => (i ? [r, r] : [r])).join(), 'tokens go in ranges: 0, under 100K, 100K-1M, 1-10M, 10-100M, 100M-1B, 1B+')
ok([0, 1, 99, 100, 999, 1000, 4999, 5000, 19999, 20000, 90000].map(c.wordRange).join() === SCHEMA.wordRanges.flatMap((r, i) => (i ? [r, r] : [r])).join(), 'words dictated go in ranges: 0, under 100, 100-1K, 1K-5K, 5K-20K, 20K+')
ok([3417882, 7.25, 1284, 0.123, 99, 0].map(c.twoFigures).join() === '3400000,7.3,1300,0.12,99,0', 'a total goes rounded to two significant figures', [3417882, 7.25, 1284, 0.123, 99, 0].map(c.twoFigures))
{
  const v = Object.fromEntries(['claude-opus-5-5', 'gpt-5.1', 'o4-mini', 'gemini-3-flash', 'gemma-4-e2b', 'grok-4', 'llama3.2', 'gpt-oss-20b', 'acme-billing-tuned'].map((m) => [m, c.vendorOf(m)]))
  const fams = Object.keys(SCHEMA.modelFamilies).filter((k) => k !== 'about')
  const listed = Object.entries(SCHEMA.vendors).filter(([k]) => k !== 'about').flatMap(([, f]) => f)
  ok(JSON.stringify(Object.values(v)) === JSON.stringify(['anthropic', 'openai', 'openai', 'google', 'google', 'xai', 'open', 'open', 'other']) && fams.every((f) => listed.includes(f)) && Object.keys(SCHEMA.vendors).filter((k) => k !== 'about').every((k) => SCHEMA.amounts[`tokens.vendor.${k}`]), 'tokens by vendor: every model family has one, each with its amount on the list', { v, missing: fams.filter((f) => !listed.includes(f)) })
  const reasons = ['notInstalled', 'signIn', 'other'].map((r) => `fail.agent.${r}`).concat(['key', 'limit', 'timeout', 'other'].map((r) => `fail.model.${r}`), ['fail.speech', 'fail.relay', 'fail.update'], ['claude', 'codex', 'gemini', 'other'].map((k) => `limits.${k}`), ['1m', '10m', '1h'].map((t) => `needs.within.${t}`), ['needs.later', 'needs.answered.phone', 'needs.answered.desktop'], ['slack', 'discord', 'teams', 'other'].map((p) => `bots.answered.${p}`))
  ok(reasons.every((n) => NAMES.has(n)), 'failures by reason, limits by agent, how fast Needs You was answered and where, and bots\' answers by platform each have their counter', reasons.filter((n) => !NAMES.has(n)))
  const why = [{ code: 'limit' }, new Error('429 Too Many Requests'), new Error('401 Unauthorized: invalid x-api-key'), Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' }), new Error('socket hang up')].map(c.failReason)
  ok(why.join() === 'limit,limit,key,timeout,other', 'a failed answer is counted by why: a limit, the key, too long, or another reason', why)
}
{
  const amounts = Object.entries(SCHEMA.amounts).filter(([k]) => k !== 'about')
  const off = amounts.filter(([, v]) => !['tokenRanges', 'timeRanges', 'wordRanges', 'memoryUseRanges'].includes(v.ranges) || !v.about).map(([k]) => k)
  const areas = amounts.filter(([k]) => k.startsWith('time.area.')).map(([k]) => k.slice(10))
  ok(off.length === 0 && ['tokens.agents.claude', 'tokens.agents.codex', 'tokens.models', 'time.meetings', 'words.dictated', 'time.battery', 'memory.peak'].every((k) => SCHEMA.amounts[k]) && areas.includes('other'), 'amounts on the list each say what they are and which ranges they go in: tokens, hours of meetings, words dictated, time in each part, hours on battery, the week\'s peak memory', { off, areas })
  // The most memory Bridge AI held at once in a week (footprint.js), as a range, never the number;
  // and the models it runs letting go of their memory (letgo.js), counted.
  ok([0, 1, 511, 512, 1023, 1024, 2047, 2048, 4095, 4096, 8191, 8192, 16383, 16384, 90000].map(c.memoryUseRange).join() === SCHEMA.memoryUseRanges.flatMap((r, i) => (i ? [r, r] : [r])).join() && NAMES.has('models.letGo') && NAMES.has('models.letGoNow'), 'peak memory goes in ranges: 0, under 500 MB, 500 MB-1 GB, 1-2, 2-4, 4-8, 8-16, 16+ GB; and models let go are counted', SCHEMA.memoryUseRanges)
  const [from, to] = c.weekSpan('2026-W47')
  ok(new Date(from).getDay() === 1 && new Date(from).getHours() === 0 && c.weekOf(new Date(from)) === '2026-W47' && c.weekOf(new Date(to - 1)) === '2026-W47' && c.weekOf(new Date(to)) === '2026-W48', 'a week runs from its Monday to the next, on this computer\'s calendar', [new Date(from).toString(), new Date(to).toString()])
  // Each part a window can say it's in (data-area, src/activeTime.js) is on the list: the tags, an
  // agent's (chief or agents), a view's (App.jsx viewArea) and the Today panel's tabs' (Dock.jsx AREA).
  const said = new Set(['chief', 'agents', 'today'])
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : /\.jsx?$/.test(e.name) ? [path.join(d, e.name)] : []))
  for (const f of walk(path.join(ROOT, 'src'))) for (const m of fs.readFileSync(f, 'utf8').matchAll(/data-area="([a-z]+)"/g)) said.add(m[1])
  const quoted = (file, re) => [...(fs.readFileSync(path.join(ROOT, 'src', file), 'utf8').match(re)?.[0] || '').matchAll(/'([a-z]+)'/g)].map((m) => m[1])
  for (const x of [...quoted('App.jsx', /const viewArea = .*$/m), ...quoted('components/Dock.jsx', /const AREA = \{[^}]*\}/)]) said.add(x)
  const missing = [...said].filter((x) => !areas.includes(x))
  ok(said.size >= 10 && missing.length === 0, 'every part of Bridge AI a window says it\'s in has its time on the list', { said: [...said], missing })
  // Tokens agents used for Bridge AI (usagesplit.js viaBridge), in a Node of its own with a data
  // folder and a Claude Code folder made for it: a conversation seen live in one of its panes for a
  // minute counts its requests then (in, the cache read and out), not one from hours before, and
  // not a conversation it never ran.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-agent-tokens-'))
  const script = `
    import fs from 'node:fs'
    import path from 'node:path'
    const accounts = await import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'server', 'accounts.js')).href)})
    const { viaBridge } = await import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'server', 'usagesplit.js')).href)})
    const t0 = Date.now() - 3600e3
    const ran = '11111111-2222-4333-8444-555555555555', other = '66666666-7777-4888-8999-000000000000'
    accounts.seenOn(ran, 'claude-default', t0); accounts.seenOn(ran, 'claude-default', t0 + 60e3)
    const dir = path.join(process.env.CLAUDE_CONFIG_DIR, 'projects', '-Users-priya-code-acme')
    fs.mkdirSync(dir, { recursive: true })
    const line = (sid, t, id, u) => JSON.stringify({ type: 'assistant', sessionId: sid, timestamp: new Date(t).toISOString(), requestId: 'r' + id, message: { id, model: 'claude-sonnet-4-5', usage: u } })
    fs.writeFileSync(path.join(dir, ran + '.jsonl'), [line(ran, t0 - 2 * 3600e3, 'm0', { input_tokens: 7000, output_tokens: 1 }), line(ran, t0 + 30e3, 'm1', { input_tokens: 1000, cache_read_input_tokens: 2000, output_tokens: 500 })].join('\\n') + '\\n')
    fs.writeFileSync(path.join(dir, other + '.jsonl'), line(other, t0 + 30e3, 'm2', { input_tokens: 9000, output_tokens: 9 }) + '\\n')
    console.log(JSON.stringify({ claude: await viaBridge('claude', t0 - 6 * 3600e3, t0 + 3600e3), codex: await viaBridge('codex', t0 - 6 * 3600e3, t0 + 3600e3) }))
    process.exit(0)`
  let got = null
  try { got = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, BRIDGE_HOME: path.join(tmp, 'data'), CLAUDE_CONFIG_DIR: path.join(tmp, 'claude'), CODEX_HOME: path.join(tmp, 'codex') }, encoding: 'utf8' }).trim().split('\n').at(-1)) } catch (e) { got = String(e.stderr || e.message).slice(0, 600) }
  ok(got?.claude?.tokens === 3500 && got.claude.byModel['claude-sonnet-4-5'] === 3500 && got.codex?.tokens === 0, 'tokens agents used for Bridge AI: a conversation it ran, while it ran it (in, the cache read and out), by model, and nothing else', got)
  fs.rmSync(tmp, { recursive: true, force: true })
}
ok(c.weekOf(new Date(2026, 9, 31)) === '2026-W44' && c.weekOf(new Date(2026, 0, 1)) === '2026-W01' && c.weekOf(new Date(2027, 0, 1)) === '2026-W53' && c.weekOf(new Date(2026, 10, 2)) === '2026-W45', 'weeks are ISO weeks (Monday to Sunday, the year their Thursday is in)')

// ---------- The project's endpoint, stood in for ----------
const got = []
// (Past the new install's own case, a kit turning usage stats on sends its first report too, as an
// install in its first week does: not what the cases after it look at.)
let keepFirsts = true
let answer = { ok: true }
const srv = http.createServer((req, res) => {
  let b = ''
  req.on('data', (d) => { b += d })
  req.on('end', () => { if (keepFirsts || req.url !== '/v1/first') got.push({ method: req.method, path: req.url, type: req.headers['content-type'], cookie: req.headers.cookie || null, body: b }); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(answer)) })
})
const port = await freePort()
await new Promise((r) => srv.listen(port, '127.0.0.1', r))
const URL_ = `http://127.0.0.1:${port}/v1/week`
const kits = []
const kitWith = async (name, env, config = {}) => { const k = await startKit(`usage-counts-${name}`, { env: { BRIDGE_COUNTS_WRITE_MS: '100', BRIDGE_COUNTS_FIRST_MS: '300', ...env }, config }); kits.push(k); return k }
const weekFiles = (data) => { try { return fs.readdirSync(path.join(data, 'telemetry')).filter((f) => /^\d{4}-W\d\d\.json$/.test(f)) } catch { return [] } }
// Features used: two Claude Code agents (a stand-in), three of the window's errors and a task for the chief.
const use = async (k, n = 1) => {
  // Looked for again, as the app does after an install: the server looked before the stand-in was there.
  if (!(await k.api('/agents/catalog')).some((a) => a.kind === 'claude' && a.installed)) throw new Error('the stand-in Claude Code isn\'t found')
  const dir = path.join(k.home, 'code', 'acme-billing')
  fs.mkdirSync(dir, { recursive: true })
  for (let i = 0; i < 2; i++) await k.api('/agents/launch', { kind: 'claude', cwd: dir, label: `Fix ${n}-${i}`, newSpace: 'acme-billing', prompt: 'idle' })
  for (let i = 0; i < 3; i++) await k.api('/ui-error', { where: 'Settings', message: `broke in ${dir}`, stack: '', url: '/' })
  await k.api('/chief/tasks', { title: 'Ship the acme-billing fix for Priya' }).catch(() => {})
}

const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
// Days far enough apart for two weeks, the first one's Wednesday at noon.
const monday = new Date(); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7) - 14); monday.setHours(12, 0, 0, 0)
const day = (n) => new Date(monday.getTime() + n * 864e5).toISOString()
try {
  // Not offered: no endpoint, or DO_NOT_TRACK.
  const none = await kitWith('none', { BRIDGE_COUNTS_URL: '' })
  const n0 = await none.api('/counts')
  ok(n0.available === false && n0.share === false && await none.api('/counts', { share: true }).then(() => false, () => true), 'no endpoint set: not offered, and it can\'t be turned on', n0)
  const dnt = await kitWith('dnt', { BRIDGE_COUNTS_URL: URL_, DO_NOT_TRACK: '1' })
  const d0 = await dnt.api('/counts')
  ok(d0.available === false && d0.refused === 'DO_NOT_TRACK' && await dnt.api('/counts', { share: true }).then(() => false, () => true), 'DO_NOT_TRACK=1: off, and it can\'t be turned on', d0)

  // On unless turned off: a new install counts from the start but sends nothing, its first report
  // included, until the card that says so has been on screen (POST /api/counts/shown), and says so
  // (notice) until you choose.
  {
    const fresh = await kitWith('default', { BRIDGE_COUNTS_URL: URL_ })
    const f0 = await fresh.api('/counts')
    await new Promise((r) => setTimeout(r, 2500))
    ok(f0.available && f0.share === true && f0.notice === true && f0.told === false && !got.some((g) => g.path === '/v1/first'), 'on unless turned off: a new install shares usage stats, says so until you choose, and sends nothing before that\'s been on screen, not even its first report', { f0, got: got.map((g) => g.path) })
    const cfg0 = JSON.parse(fs.readFileSync(path.join(fresh.data, 'config.json'), 'utf8'))
    ok(/Usage stats are on\. Nothing is sent until a window of Bridge AI has said so, or a day has passed\. To turn them off: Settings › About & Updates, or BRIDGE_TELEMETRY=0/.test(fresh.log()) && Date.parse(cfg0.counts?.since) > 0 && cfg0.counts?.share === undefined, 'its log says so as it starts (for a server no window looks at), and when that began is kept, with no choice saved', { counts: cfg0.counts, log: fresh.log().split('\n').filter((l) => /are on\./.test(l)) })
    const shown = await fresh.api('/counts/shown', {})
    ok(shown.share === true && shown.told === true && shown.notice === true, 'once the card has been on screen, what\'s counted can go, and it still asks until you choose', shown)
    const pf = (await fresh.api('/counts/preview')).report
    const allowed = (k, v) => SCHEMA.values[k].includes(v)
    ok(/^macOS \d+\.\d+$|^Windows 1[01]|^[A-Z][a-z]+/.test(pf.osVersion) && typeof pf.chip === 'string' && pf.chip.length > 1 && allowed('memory', pf.memory) && allowed('cores', pf.cores) && allowed('phones', pf.phones) && allowed('computers', pf.computers), 'a report says the system\'s version, the chip\'s family, memory and cores (ranges), and the phones and other computers linked', { osVersion: pf.osVersion, chip: pf.chip, memory: pf.memory, cores: pf.cores, phones: pf.phones, computers: pf.computers })
    ok(Object.entries(pf.features).every(([k, v]) => SCHEMA.features[k]?.values.includes(v)) && pf.features.updateChecks === 'on' && pf.features.relay === 'none' && Array.isArray(pf.agents), 'the features on, each one of the list\'s values, and the agents installed', { features: pf.features, agents: pf.agents })
    await fresh.api('/counts/window', { language: 'de', appearance: 'dark', theme: 'ocean', secret: ['', 'Users', 'priya'].join('/') })
    const pw = (await fresh.api('/counts/preview')).report.features
    ok(pw.language === 'de' && pw.appearance === 'dark' && pw.theme === 'ocean' && !JSON.stringify(pw).includes('priya'), 'a window says its language and look, and nothing else it might send is kept', pw)
    // A new install says so once, the day it happens: a day's report only goes the day after.
    const firstGot = await until(() => got.find((g) => g.path === '/v1/first'), 5000)
    const fr = firstGot ? JSON.parse(firstGot.body) : null
    const kept = path.join(fresh.data, 'telemetry', 'sent', 'first.json')
    ok(!!fr && Object.keys(fr).join() === Object.keys(SCHEMA.firstReport.report).join() && fr.day === new Date().toLocaleDateString('sv') && fr.app && ['arm64', 'x64'].includes(fr.arch) && /^[0-9a-f]{24}$/.test(fr.nonce), 'a new install sends a first report soon after it starts: the day, its version, system and chip, nothing else', fr)
    ok(fs.existsSync(kept) && JSON.parse(fs.readFileSync(kept, 'utf8')).nonce === fr?.nonce, 'and keeps a copy with the reports sent', kept)
    fresh.stop()
    const again = await kitWith('default-again', { BRIDGE_COUNTS_URL: URL_, BRIDGE_HOME: fresh.data })
    await new Promise((r) => setTimeout(r, 1500))
    ok(got.filter((g) => g.path === '/v1/first').length === 1 && !/Nothing is sent until/.test(again.log()), 'started again: the first report isn\'t sent twice, and its log has nothing more to say', got.map((g) => g.path))
    again.stop()
    got.length = 0
  }

  // A server no window looks at (on its own, or in Docker): within its first day its log says usage
  // stats and crash reports are on, and nothing goes; a day after it first did, with no window to
  // show the card, they go (its first report, a crash's report by itself), and the card still shows
  // in a window that opens until you choose. Not where a window of Bridge AI has opened (the card is
  // its to show), nor with usage stats off by choice, nor with BRIDGE_TELEMETRY=0.
  {
    const BOTH = { BRIDGE_COUNTS_URL: URL_, BRIDGE_CRASHES_URL: `http://127.0.0.1:${port}/v1/report` }
    const crash = (k, message) => k.api('/ui-error', { where: 'Board', message, stack: `TypeError: ${message}\n    at Board (/x.js:1:1)`, url: '/' })
    // (Sent by itself, a crash's error is codes only: known by its kind, never its words.)
    const reported = () => got.some((g) => { try { return g.path === '/v1/report' && /^The window hit an error: TypeError\b/.test(JSON.parse(g.body).title) } catch { return false } })
    const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString()
    const within = await kitWith('headless-day', BOTH, { setupDone: true, counts: { since: ago(1) } })
    await crash(within, 'crashed within the day')
    await new Promise((r) => setTimeout(r, 1500))
    ok(/Usage stats and crash reports are on\. Nothing is sent until a window of Bridge AI has said so, or a day has passed\./.test(within.log()) && (await within.api('/counts')).told === false && !got.length, 'a server no window has opened, within its first day: its log says usage stats and crash reports are on, and nothing is sent', got.map((g) => g.path))
    await within.api('/counts/window', { language: 'en' })
    ok(!!JSON.parse(fs.readFileSync(path.join(within.data, 'config.json'), 'utf8')).counts?.window, 'a window of Bridge AI opening there is kept (the card is that window\'s to show)')
    within.stop()
    const headless = await kitWith('headless', BOTH, { setupDone: true, counts: { since: ago(48) } })
    await crash(headless, 'crashed on a server no window looks at')
    const went = await until(() => reported() && got.some((g) => g.path === '/v1/first'), 6000)
    const h = await headless.api('/counts')
    ok(!!went && h.told === true && h.notice === true && !/Nothing is sent until/.test(headless.log()), 'a day after it first had them on, with no window: a crash\'s report and its first report go, its log has nothing more to say, and a window opening would still show the card until you choose', { got: got.map((g) => g.path), h })
    headless.stop()
    got.length = 0
    const windowed = await kitWith('headless-windowed', BOTH, { setupDone: true, counts: { since: ago(48), window: '2026-01-01' } })
    const chose = await kitWith('headless-off', BOTH, { setupDone: true, counts: { since: ago(48), share: false } })
    const env0 = await kitWith('headless-env', { ...BOTH, BRIDGE_TELEMETRY: '0' }, { setupDone: true, counts: { since: ago(48) } })
    for (const k of [windowed, chose, env0]) await crash(k, `crashed on ${k.dir}`)
    await new Promise((r) => setTimeout(r, 2000))
    const st = await Promise.all([windowed, chose, env0].map((k) => k.api('/counts')))
    ok(!got.length && st.every((s) => !s.told) && [windowed, chose, env0].every((k) => !/Nothing is sent until/.test(k.log())), 'not where a window has opened, nor with usage stats off by choice (crash reports left on by default wait for the card), nor with BRIDGE_TELEMETRY=0: nothing is sent, and no line in the log', { got: got.map((g) => g.path), st: st.map((s) => [s.share, s.told]) })
    for (const k of [windowed, chose, env0]) k.stop()
    got.length = 0
    keepFirsts = false
  }

  // Turned off: nothing at all.
  const k = await kitWith('on', { BRIDGE_COUNTS_URL: URL_, BRIDGE_COUNTS_NOW: day(2), BRIDGE_COUNTS_MINUTE_MS: '200' }, { name: 'Priya Raman', counts: { share: false } })
  k.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
  await k.api('/setup', { name: 'Priya Raman' })
  const s0 = await k.api('/counts')
  ok(s0.available === true && s0.share === false && s0.to === `127.0.0.1:${port}` && s0.sent.length === 0, 'turned off: offered and off', s0)
  await use(k, 1)
  await new Promise((r) => setTimeout(r, 900))
  const p0 = await k.api('/counts/preview')
  ok(weekFiles(k.data).length === 0 && !fs.existsSync(path.join(k.data, 'telemetry')), 'off: agents, errors and a task count for nothing, and nothing is written down', fs.existsSync(path.join(k.data, 'telemetry')) && fs.readdirSync(path.join(k.data, 'telemetry')))
  ok(got.length === 0, 'and nothing is sent', got)
  const idle = await k.api('/counts/active', {})
  ok(idle.counted === false && p0.report.activeTime === '0' && p0.report.openTime === '0', 'off: no time in use or open is counted either', { idle, active: p0.report.activeTime, open: p0.report.openTime })
  ok(p0.share === false && JSON.stringify(p0.report.counts) === '{}' && JSON.stringify(p0.report.amounts) === '{}' && p0.report.daysActive === 0 && p0.report.nonce === '(new for each report)' && p0.report.app && p0.report.os, 'what would be sent: a week with no counts, what it says about this computer and nothing else', p0)

  // On.
  const s1 = await k.api('/counts', { share: true })
  ok(s1.share === true, 'turned on')
  await use(k, 2)
  const a1 = await k.api('/counts/active', { area: 'meetings' })
  const a2 = await k.api('/counts/active', { area: 'studio' })
  await k.api('/dictations', { text: 'Send Priya the acme-billing numbers before Friday' })
  // Needs You (the fleet is watched while a window is open, so one is: the events stream): an agent
  // asking counted once it needs you, then answered here within a minute.
  const feed = new AbortController()
  fetch(`${k.url}/api/events`, { headers: { Accept: 'text/event-stream' }, signal: feed.signal }).then(async (r) => { for await (const _ of r.body) { /* read, so it stays open */ } }).catch(() => {})
  const asking = await k.api('/agents/launch', { kind: 'claude', cwd: path.join(k.home, 'code', 'acme-billing'), label: 'Deploy', newSpace: 'acme-billing', prompt: 'ask npm run deploy' })
  const waited = await until(async () => (await k.api('/fleet')).agents.some((a) => a.paneId === asking.paneId && a.status === 'blocked'), 20000)
  await new Promise((r) => setTimeout(r, 2500)) // (a look at the fleet sees it waiting)
  await k.api(`/agents/${encodeURIComponent(asking.paneId)}/keys`, { keys: ['1'] })
  const carried = await until(async () => (await k.api('/fleet')).agents.some((a) => a.paneId === asking.paneId && a.status !== 'blocked'), 20000)
  await new Promise((r) => setTimeout(r, 2500))
  feed.abort()
  await new Promise((r) => setTimeout(r, 600))
  const p1 = await k.api('/counts/preview')
  const r1 = p1.report
  ok(a1.counted === true && a2.counted === false && r1.activeTime === 'under 1 hour' && r1.openTime === 'under 1 hour', 'on: a minute in use is counted once however many windows say so, and the minutes it runs are counted, each sent as a range', { a1, a2, active: r1.activeTime, open: r1.openTime })
  ok(r1.amounts['time.area.meetings'] === 'under 1 hour' && !r1.amounts['time.area.studio'] && r1.amounts['words.dictated'] === 'under 100' && r1.counts['dictations.saved'] === '1' && !JSON.stringify(r1.amounts).includes('Priya'), 'and the part of Bridge AI it was in, and the words dictated, each as a range (never the words)', r1.amounts)
  ok(JSON.stringify(r1.totals) === JSON.stringify({ 'words.dictated': 7 }) && r1.recentWeeks === 1, 'the words dictated as a total too (rounded to two figures), and one week used of the last four', { totals: r1.totals, recentWeeks: r1.recentWeeks })
  ok(r1.counts['firsts.agent'] === '1' && r1.counts['firsts.dictation'] === '1' && r1.counts['firsts.chief'] === '1', 'and the first agent, dictation and Chief of Staff task on this computer, once each (three agents started, one first)', r1.counts)
  ok(waited && carried && r1.counts['needs.raised'] === '1' && r1.counts['needs.answered.desktop'] === '1' && r1.counts['needs.within.1m'] === '1' && !r1.counts['needs.answered.phone'] && !r1.counts['phone.approvals'], 'an agent that needed you: counted once, and answered on this computer within a minute', { waited, carried, counts: r1.counts })
  ok(p1.share && p1.goes === 'after this week' && r1.counts['agents.started.claude'] === '2-5' && r1.counts['agents.model.default'] === '2-5' && r1.counts['errors.window'] === '2-5' && r1.counts['chief.tasks'] === '1' && r1.daysActive === 1 && r1.installAge === 'week 1', 'on: what would be sent is this week so far, in ranges (agents started, on their own default model, errors, a task)', p1)
  ok(got.length === 0 && weekFiles(k.data).length === 1, 'kept on this computer until the week is over', { got, files: weekFiles(k.data) })
  const gone = async (kit) => { kit.stop(); await until(async () => !(await fetch(`${kit.url}/api/config`).then(() => true, () => false)), 10000, 100) }
  await gone(k)

  // The next week: the report goes, exactly as shown.
  const next = await kitWith('next', { BRIDGE_COUNTS_URL: URL_, BRIDGE_COUNTS_NOW: day(9), BRIDGE_HOME: k.data })
  next.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
  const went = await until(() => got.length > 0, 8000)
  const sent = went ? JSON.parse(got[0].body) : null
  ok(went && got[0].method === 'POST' && got[0].path === '/v1/week' && /application\/json/.test(got[0].type) && !got[0].cookie, 'once the week is over: one POST of JSON to the endpoint, no cookies', got)
  ok(JSON.stringify(sent) === JSON.stringify(r1), 'and it is exactly what What would be sent showed', { sent, shown: r1 })
  const dayGot = await until(() => got.find((g) => g.path === '/v1/day'), 5000)
  const dr = dayGot ? JSON.parse(dayGot.body) : null
  ok(!!dr && Object.keys(dr).join() === Object.keys(SCHEMA.dayReport.report).join() && dr.app && dr.crashed === false && dr.activeTime === 'under 5 minutes' && /^[0-9a-f]{24}$/.test(dr.nonce) && dr.day < new Date(day(9)).toISOString().slice(0, 10), 'and a day\'s report for a day it ran: its version, the system, how often it started, whether it crashed, and its minute in use as a range', dr)
  const all = JSON.stringify(sent)
  const personal = ['Priya', 'acme', 'Fix ', k.home, os.homedir(), os.userInfo().username, os.hostname().replace(/\.local$/, '')].filter((v) => v && all.includes(v))
  ok(!!sent && Object.keys(sent).join() === Object.keys(SCHEMA.report).join() && Object.keys(sent.counts).every((n) => NAMES.has(n)) && Object.values(sent.counts).every((v) => SCHEMA.buckets.includes(v)) && Object.entries(sent.amounts).every(([n, v]) => SCHEMA[SCHEMA.amounts[n]?.ranges]?.includes(v)) && personal.length === 0, 'nothing personal in it: the fields on the list, counts on the list in ranges, no name, path, project, user or computer', { personal, sent })
  ok(/^[0-9a-f]{24}$/.test(sent?.nonce || '') && !/"\w*id"\s*:/i.test(all) && !/[\\/]/.test(all), 'and no ID (only a nonce for this report) and nothing like a path', all)
  const kept = (() => { try { return JSON.parse(fs.readFileSync(path.join(k.data, 'telemetry', 'sent', `${sent.week}.json`), 'utf8')) } catch { return null } })()
  const s2 = await next.api('/counts')
  ok(JSON.stringify(kept) === JSON.stringify(sent) && s2.sent.join() === sent.week && JSON.stringify(await next.api(`/counts/sent/${sent.week}`)) === JSON.stringify(sent) && weekFiles(k.data).length === 0, 'a copy of what went is kept, and listed', { kept, s2 })
  // A new week, a new nonce.
  await use(next, 3)
  await new Promise((r) => setTimeout(r, 600))
  const p2 = await next.api('/counts/preview')
  ok(p2.report?.nonce && p2.report.nonce !== sent.nonce && p2.report.week !== sent.week, 'next week\'s report has a nonce of its own: nothing ties the two together', [p2.report?.nonce, sent.nonce])
  ok(p2.report.recentWeeks === 2 && !p2.report.counts['firsts.agent'] && p2.report.counts['agents.started.claude'], 'it says two of the last four weeks were used, and a first agent isn\'t counted again', { recentWeeks: p2.report.recentWeeks, counts: p2.report.counts })
  await gone(next)

  // The endpoint says stop: sharing turns off, and says why.
  answer = { stop: true, why: 'The project has stopped collecting usage counts.' }
  const later = await kitWith('stop', { BRIDGE_COUNTS_URL: URL_, BRIDGE_COUNTS_NOW: day(16), BRIDGE_HOME: k.data })
  later.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
  // (It turns off first, so nothing more is counted, then forgets what it had: a moment apart.)
  const stopped = await until(async () => { const s = await later.api('/counts'); return s.share === false && s.stopped && !weekFiles(k.data).length && s }, 8000)
  ok(!!stopped && /stopped collecting/.test(stopped.stopped) && weekFiles(k.data).length === 0, 'the endpoint says stop: sharing turns off, saying why, and what wasn\'t sent is forgotten', stopped || { status: await later.api('/counts'), files: weekFiles(k.data) })
  answer = { ok: true }
  // Turned off by you: what wasn't sent is forgotten.
  await later.api('/counts', { share: true })
  await use(later, 4)
  await new Promise((r) => setTimeout(r, 600))
  const before = weekFiles(k.data).length
  await later.api('/counts', { share: false })
  ok(before === 1 && weekFiles(k.data).length === 0 && (await later.api('/counts/preview')).share === false, 'turned off: what was counted and not sent is forgotten', { before, after: weekFiles(k.data) })

  // ---------- In the app: the card ----------
  // After setup a short card says usage stats and crash reports are on, until you choose: one line
  // (under 140 characters), OK, Details and the Privacy Policy (boldbridge.ai/privacy), and no Turn
  // off. Details opens Settings › About & Updates at Privacy: what's sent and what never is, with both
  // switches in view. Neither Details nor closing Settings is an OK (the card stays); the switches
  // there turn each off at once, and the card goes, kept as your choice (a reload shows no card). OK
  // keeps usage stats on, and crash reports as they are. On a phone the card sits above the tabs, and
  // waits (unseen, so nothing goes yet) while the Settings tab shows, where Details takes it.
  {
    const CRASH = { BRIDGE_CRASHES_URL: `http://127.0.0.1:${port}/v1/report` }
    const kc = await kitWith('card', { BRIDGE_COUNTS_URL: URL_, ...CRASH }, { name: 'Priya Raman' })
    await kc.api('/setup', { name: 'Priya Raman' })
    const { ctx, p } = await page(b, kc.url)
    await p.locator('.topbar .search-btn').waitFor({ timeout: 15000 }).catch(() => {})
    const card = p.locator('.stats-notice')
    await card.waitFor({ timeout: 15000 }).catch(() => {})
    const says = (await card.locator('.stats-notice-says').innerText().catch(() => '')).trim()
    const toldNow = await until(async () => (await kc.api('/counts')).told, 5000)
    ok(/^Bridge AI sends anonymous usage stats and crash reports\b/.test(says) && /Never your code or what you type\.$/.test(says) && says.length < 140 && !!toldNow, 'after setup, a short card says usage stats and crash reports are on and what never goes, in under 140 characters, and from then on they can go', { says, length: says.length })
    const acts = (await card.locator('button').allInnerTexts()).map((x) => x.trim())
    const policy = card.locator('a', { hasText: 'Privacy Policy' })
    const link = { href: await policy.getAttribute('href').catch(() => null), target: await policy.getAttribute('target').catch(() => null) }
    ok(JSON.stringify(acts) === '["OK","Details"]' && await card.locator('button.primary', { hasText: 'OK' }).count() === 1 && link.href === 'https://boldbridge.ai/privacy' && link.target === '_blank', 'on it: OK (the primary button) and Details, no Turn off, and the Privacy Policy at boldbridge.ai/privacy, opened in the browser', { acts, link })
    await shot(p, `${tag}usage-counts-card`)
    // Settings at Privacy, from Details: what it lists, and whether both switches are in view (in
    // the panel, and on a phone above its tabs), once it's scrolled there.
    const privacy = (q) => q.evaluate(() => {
      const at = (sel) => document.querySelector(`.modal.settings ${sel}`)?.getBoundingClientRect()
      const box = at('.st-scroll')
      const tabs = document.querySelector('.tabbar')?.getBoundingClientRect()
      const bottom = Math.min(box?.bottom ?? 0, tabs?.top ?? Infinity)
      const sw = [at('[data-setting="usage-counts"] input'), at('[data-setting="crash-reports"] input')]
      const inView = !!box && sw.every((r) => r && r.height > 0 && r.top >= box.top && r.bottom <= bottom)
      return { inView, what: document.querySelector('.modal.settings .counts-what')?.innerText || '', on: [...document.querySelectorAll('.modal.settings [data-setting="usage-counts"] input, .modal.settings [data-setting="crash-reports"] input')].map((x) => x.checked) }
    })
    const lists = (x) => /What's sent/.test(x.what) && /Which features are used and how much/.test(x.what) && /crash reports, with names, folders, emails and keys taken out/.test(x.what) && /Never sent/.test(x.what) && /Your code, what you type or say/.test(x.what) && /an ID for you or this computer/.test(x.what)
    await card.locator('button', { hasText: 'Details' }).click()
    const there = await until(async () => { const x = await privacy(p); return x.inView && lists(x) && x }, 10000, 100)
    ok(!!there && there.on.join() === 'true,true', 'Details: Settings › About & Updates at Privacy, saying what\'s sent and what never is, with both switches (on) in view', there || await privacy(p))
    await shot(p, `${tag}usage-counts-details`)
    // Neither Details nor closing Settings is an OK: the card stays, and nothing is chosen.
    const chose = () => (JSON.parse(fs.readFileSync(path.join(kc.data, 'config.json'), 'utf8')).counts || {}).share
    await p.locator('.modal.settings button[aria-label="Close settings"]').click()
    await p.locator('.modal.settings').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {})
    await p.waitForTimeout(600)
    const stays = await kc.api('/counts')
    ok(stays.notice === true && chose() === undefined && await card.isVisible(), 'Details, then closing Settings, isn\'t an OK: the card stays and nothing is chosen', { notice: stays.notice, chose: chose() })
    // The switches there: usage stats off at once (nothing more goes), the card gone; crash reports too.
    await card.locator('button', { hasText: 'Details' }).click()
    await until(async () => (await privacy(p)).inView, 10000, 100)
    await p.locator('.modal.settings [data-setting="usage-counts"] input').click()
    const statsOff = await until(async () => { const s = await kc.api('/counts'); return s.share === false && !s.notice && (await kc.api('/counts/preview')).share === false && s }, 5000, 100)
    const cardGone = await until(async () => (await p.locator('.stats-notice').count()) === 0, 5000, 100)
    await p.locator('.modal.settings [data-setting="crash-reports"] input').click()
    const crashOff = await until(async () => (await kc.api('/crashes/sending')).send === false, 5000, 100)
    ok(!!statsOff && !!cardGone && !!crashOff, 'turned off there: usage stats stop at once and the card goes, and crash reports turn off with their own switch', { statsOff, cardGone, crashOff })
    await p.reload()
    await p.locator('.topbar .search-btn').waitFor({ timeout: 15000 }).catch(() => {})
    await p.waitForTimeout(1200)
    const saved = JSON.parse(fs.readFileSync(path.join(kc.data, 'config.json'), 'utf8'))
    ok(saved.counts?.share === false && saved.crashReports?.send === false && await p.locator('.stats-notice').count() === 0, 'each kept as a choice: no card again', { counts: saved.counts, crashReports: saved.crashReports })
    // What's on screen says which part of Bridge AI it is (time in each, src/activeTime.js).
    const parts = await p.evaluate(() => [...document.querySelectorAll('[data-area]')].map((e) => e.dataset.area))
    ok(parts.length > 0 && parts.every((a) => AREAS.includes(a)), 'what\'s on screen says which part of Bridge AI it is, each on the list', parts)
    await ctx.close()
    kc.stop()
    // On a phone: opened at the Settings tab the card waits, unseen, and nothing can go yet; on
    // another tab it shows above the tabs, and Details takes it to Settings at Privacy, its switches in view.
    const kp = await kitWith('card-phone', { BRIDGE_COUNTS_URL: URL_, ...CRASH }, { name: 'Priya Raman' })
    await kp.api('/setup', { name: 'Priya Raman' })
    const { ctx: cp, p: pp } = await page(b, kp.url, { phone: true, store: { 'cc-mtab': 'settings' } })
    const pcard = pp.locator('.stats-notice')
    await pp.locator('.tabbar [role="tab"]').first().waitFor({ timeout: 15000 }).catch(() => {})
    await pcard.waitFor({ state: 'attached', timeout: 15000 }).catch(() => {})
    await pp.waitForTimeout(2000)
    const waiting = { there: await pcard.count(), shown: await pcard.isVisible(), told: (await kp.api('/counts')).told }
    ok(waiting.there === 1 && !waiting.shown && waiting.told === false, 'phone, at the Settings tab: the card waits, unseen, and nothing can go yet', waiting)
    await pp.locator('.tabbar [role="tab"]').first().click()
    const seen = await until(async () => (await pcard.isVisible()) && (await kp.api('/counts')).told, 5000, 100)
    const fits = await pp.evaluate(() => { const r = document.querySelector('.stats-notice')?.getBoundingClientRect(); const tabs = document.querySelector('.tabbar')?.getBoundingClientRect(); return !!r && !!tabs && r.left >= 0 && r.right <= innerWidth && r.bottom <= tabs.top && r.height < 160 && document.documentElement.scrollWidth <= innerWidth && { height: r.height, gap: tabs.top - r.bottom } })
    ok(!!seen && !!fits, 'on another tab it shows, above the tabs and inside the screen, and from then on they can go', { seen, fits })
    await shot(pp, `${tag}usage-counts-card-phone`)
    await pcard.locator('button', { hasText: 'Details' }).click()
    const phoneThere = await until(async () => { const x = await privacy(pp); return x.inView && lists(x) && !(await pcard.isVisible()) && x }, 10000, 100)
    ok(!!phoneThere && (await kp.api('/counts')).notice === true, 'phone, Details: the Settings tab at Privacy, what\'s sent and both switches in view, the card out of the way (and still not an OK)', phoneThere || await privacy(pp))
    await shot(pp, `${tag}usage-counts-details-phone`)
    await cp.close()
    kp.stop()
    // OK: both kept on, as a choice (crash reports were on).
    const ko = await kitWith('card-ok', { BRIDGE_COUNTS_URL: URL_, ...CRASH }, { name: 'Priya Raman' })
    await ko.api('/setup', { name: 'Priya Raman' })
    // (Saving refused while failSave. Chromium only: Playwright's WebKit lets the app's POST past a route.)
    let failSave = which !== 'webkit'
    const refuse = (r) => (failSave && r.request().method() === 'POST' ? r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'The disk is full' }) }) : r.fallback())
    const { ctx: c2, p: p2 } = await page(b, ko.url, { before: async (c) => { await c.route('**/api/counts', refuse); await c.route('**/api/crashes/sending', refuse) } })
    // A second window of the same computer, with the card too: OK in the first takes it from both.
    const { ctx: c3, p: p3 } = await page(b, ko.url)
    await p2.locator('.stats-notice').waitFor({ timeout: 15000 }).catch(() => {})
    await p3.locator('.stats-notice').waitFor({ timeout: 15000 }).catch(() => {})
    // A choice that can't be saved says why, and the card stays.
    if (failSave) {
      await p2.locator('.stats-notice button', { hasText: 'OK' }).click()
      const why = await until(async () => (await p2.locator('.stats-notice [role="alert"]').innerText().catch(() => '')) || null, 5000, 100)
      ok(/Couldn't save that: The disk is full/.test(why || '') && await p2.locator('.stats-notice').count() === 1, 'a choice that can\'t be saved says why, and the card stays', why)
      failSave = false
    }
    await p2.locator('.stats-notice button', { hasText: 'OK' }).click()
    const kept = await until(async () => { const [s, c] = await Promise.all([ko.api('/counts'), ko.api('/crashes/sending')]); return s.share === true && !s.notice && c.send === true && { s, c } }, 5000)
    ok(!!kept, 'OK: usage stats and crash reports both kept on, as a choice (no card again)', kept)
    const gone = await until(async () => (await p2.locator('.stats-notice').count()) === 0 && (await p3.locator('.stats-notice').count()) === 0, 5000, 100)
    ok(!!gone, 'OK: the card goes at once, from this window and from another window that had it, with no reload', { here: await p2.locator('.stats-notice').count(), other: await p3.locator('.stats-notice').count() })
    await c2.close()
    await c3.close()
    ko.stop()
    // Crash reports turned off in Details, then OK: usage stats kept on, crash reports left off.
    const kx = await kitWith('card-crash-off', { BRIDGE_COUNTS_URL: URL_, ...CRASH }, { name: 'Priya Raman' })
    await kx.api('/setup', { name: 'Priya Raman' })
    await kx.api('/crashes/sending', { send: false })
    const { ctx: c5, p: p5 } = await page(b, kx.url)
    await p5.locator('.stats-notice').waitFor({ timeout: 15000 }).catch(() => {})
    await p5.locator('.stats-notice button', { hasText: 'OK' }).click()
    const asThey = await until(async () => { const [s, c] = await Promise.all([kx.api('/counts'), kx.api('/crashes/sending')]); return s.share === true && !s.notice && (await p5.locator('.stats-notice').count()) === 0 && { s: s.share, c: c.send } }, 5000, 100)
    ok(!!asThey && asThey.c === false, 'crash reports turned off in Details, then OK: usage stats kept on, crash reports left off', asThey)
    await c5.close()
    kx.stop()
    // 3.22.1's offer beside Bridge AI's relay, declined with No thanks (kept in that browser only): a
    // no, saved as one (usage counts off, a choice) as the window opens, with no card saying they're on.
    const kd = await kitWith('card-declined', { BRIDGE_COUNTS_URL: URL_, ...CRASH }, { name: 'Priya Raman' })
    await kd.api('/setup', { name: 'Priya Raman' })
    const { ctx: c4, p: p4 } = await page(b, kd.url, { store: { 'cc-stats-offer-declined': 1 } })
    await p4.locator('.topbar .search-btn').waitFor({ timeout: 15000 }).catch(() => {})
    const declined = await until(async () => { const s = await kd.api('/counts'); return s.share === false && !s.notice && s }, 8000)
    await p4.waitForTimeout(1200)
    const kept4 = JSON.parse(fs.readFileSync(path.join(kd.data, 'config.json'), 'utf8')).counts || {}
    const left = await p4.evaluate(() => localStorage.getItem('cc-stats-offer-declined'))
    ok(!!declined && kept4.share === false && !kept4.shown && await p4.locator('.stats-notice').count() === 0 && left === null, '3.22.1\'s No thanks, kept in a browser, is saved as usage counts off (a choice) as the window opens: no card, and nothing left in the browser', { declined, kept4, left })
    await c4.close()
    kd.stop()
  }

  // ---------- In the app: Settings › About & Updates ----------
  // Settings › About & Updates, once what it shows has come: want, what that kit should show (the
  // Usage counts section loads by itself, after the rest, so a slow computer shows it later).
  // Asked for until Settings is there: the app listens a moment after its top bar shows, and one
  // asked for in between is lost (a slow computer leaves time for it: About & Updates said nothing).
  // late: a page whose app listens that much later (the check of this, below).
  const about = async (kit, want, late = 0) => {
    const { ctx, p } = await page(b, kit.url, { before: late ? (c) => c.addInitScript((ms) => { const add = window.addEventListener; window.addEventListener = function (type, ...rest) { if (type === 'bridge-open-settings') { setTimeout(() => add.call(this, type, ...rest), ms); return } return add.call(this, type, ...rest) } }, late) : undefined })
    await p.locator('.topbar .search-btn').waitFor({ timeout: 15000 }).catch(() => {})
    await until(async () => (await p.locator('.modal.settings').count()) > 0 || (await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'about' } }))), false), 10000, 300)
    await until(async () => /Report a problem/.test(await p.locator('.st-body').innerText().catch(() => '')), 8000)
    if (want) await until(async () => want.test(await p.locator('.st-body').innerText().catch(() => '')), 10000)
    else await p.waitForTimeout(1500)
    return { ctx, p, text: await p.locator('.st-body').innerText().catch(() => '') }
  }
  {
    const { ctx, text } = await about(none)
    ok(/Report a problem/.test(text) && !/Usage counts/i.test(text), 'no endpoint: About & Updates says nothing about usage counts', text.slice(-400))
    await ctx.close()
  }
  {
    // A page whose app listens 1.5 s after its top bar shows, as on a slow computer.
    const { ctx, text } = await about(none, null, 1500)
    ok(/Report a problem/.test(text), 'About & Updates opens even when the app listens a while after it shows (the first time it\'s asked, it isn\'t yet)', text.slice(-200))
    await ctx.close()
  }
  {
    const { ctx, text } = await about(dnt, /Off on this computer/)
    ok(/Usage Counts/.test(text) && /Off on this computer: DO_NOT_TRACK is set\./.test(text) && !/Share anonymous usage counts/.test(text), 'DO_NOT_TRACK: a line saying it\'s off, and no switch', text.slice(-400))
    await ctx.close()
  }
  {
    const { ctx, p, text } = await about(later, /Share anonymous usage counts/)
    const box = p.locator('label', { hasText: 'Share anonymous usage counts' }).locator('input')
    ok(/Usage Counts/.test(text) && await box.count() === 1 && !(await box.isChecked()), 'with an endpoint: the switch, off', text.slice(-600))
    // Where they go and what they carry, in a line; all of it under More.
    const line = p.locator('label', { hasText: 'Share anonymous usage counts' }).locator('xpath=following-sibling::p[1]')
    const before = /update channel and its rollout bucket/.test(await line.innerText().catch(() => ''))
    await line.locator('.st-more').click()
    const all = await line.locator('.st-more-text').innerText().catch(() => '')
    ok(/127\.0\.0\.1/.test(text) && !before && /update channel and its rollout bucket/.test(all), 'saying where a report goes, and under More all it carries, its update channel and rollout bucket too', [text.slice(-900), all])
    // In About & Updates' order: the betas, then Privacy (usage counts and crash reports in it), the
    // AI providers a phone may send to beside it, then reporting a problem; the rest under Advanced.
    const heads = await p.evaluate(() => [...document.querySelectorAll('.st-body .st-sec > h4')].filter((h) => !h.closest('.st-adv')).map((h) => h.innerText.trim()))
    const inPrivacy = await p.locator('.st-body [data-setting="privacy"] h5').allInnerTexts()
    ok(JSON.stringify(heads.slice(-4)) === JSON.stringify(['Beta Features', 'Privacy', 'AI Providers', 'Report a problem or suggest something']) && inPrivacy.map((x) => x.trim()).includes('Usage Counts'), 'Beta Features, then Privacy with Usage Counts in it, AI Providers beside it, then reporting a problem, before Advanced', { heads, inPrivacy })
    await p.locator('button', { hasText: 'See exactly what would be sent' }).click()
    const shown = await until(async () => { const x = await p.locator('.counts-doc').innerText().catch(() => ''); return /Nothing is counted while this is off/.test(x) && /"counts": \{\}/.test(x) && x }, 5000)
    ok(!!shown, 'See exactly what would be sent: nothing is counted while it\'s off, and the report it would be', await p.locator('.counts-doc').innerText().catch(() => ''))
    await p.locator('.counts-doc summary').click()
    ok(/agents\.started\.claude/.test(await p.locator('.counts-list').innerText().catch(() => '')), 'with everything that can be counted')
    await box.click()
    const on = await until(async () => (await later.api('/counts')).share === true && /so far/.test(await p.locator('.counts-doc').innerText().catch(() => '')), 5000)
    ok(!!on && await box.isChecked(), 'turned on there, it shows this week so far')
    await p.waitForTimeout(300)
    await shot(p, `${tag}usage-counts`)
    await box.click()
    ok(!!(await until(async () => (await later.api('/counts')).share === false, 4000)), 'and off again')
    await ctx.close()
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
} finally {
  for (const k of kits) k.stop()
  srv.close()
  await b.close()
  fs.rmSync(process.env.BRIDGE_HOME, { recursive: true, force: true })
}

process.exit(done().fail ? 1 : 0)
