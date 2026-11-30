// Usage counts, on unless you turn them off (server/counts.js, shared/telemetry-schema.json), with
// the project's endpoint stood in for on this computer (and its crash server, for the notice). The
// list: every name the code counts is on it, and so is every kind of agent; counts go in ranges;
// weeks are ISO weeks. Not offered with no endpoint, nor with DO_NOT_TRACK=1. On by default, said
// before anything goes: a new install sends nothing, not its first report nor a crash's, until
// setup's first step has said so (with what's sent and Turn off, which turns both off as a choice);
// a computer from 3.22.1 that never chose (off then) is on, says so once in a card (OK, Turn off,
// on a phone too) and sends nothing before; one that chose, on or off, keeps it with no notice; one
// with only crash reports left to its default is told only of those; BRIDGE_TELEMETRY=0 and
// DO_NOT_TRACK=1 keep both off whatever was chosen; a server no window has opened sends once a day
// has passed, and its log says so. Turned off: agents started, errors and tasks count for nothing,
// nothing is written down and nothing is sent, and what would be sent is a week with no counts. On:
// they're counted, What would be sent shows the week so far, and once the week is over the report
// that goes is exactly that, with nothing personal in it (no name, path, folder, user or computer
// name, no ID: its nonce is new each week), kept in telemetry/sent. The endpoint saying stop turns
// sharing off and says why; turning it off forgets what wasn't sent. In the app, Settings › About &
// Updates: nothing with no endpoint, a line with DO_NOT_TRACK, and the switch saying its default,
// off with What would be sent, then on; the phone's Settings the same.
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
  const off = [...used].filter((n) => !NAMES.has(n))
  ok(used.size >= 10 && off.length === 0, 'every name the code counts is on the public list (shared/telemetry-schema.json)', { used: [...used], off })
  const { AGENTS, CHAT } = await import('../../server/agents.js')
  const kinds = [...AGENTS, CHAT].map((a) => a.kind)
  ok(kinds.every((k) => NAMES.has(`agents.started.${k}`)), 'and every kind of agent has its own counter (a new one is added to the list in public)', kinds.filter((k) => !NAMES.has(`agents.started.${k}`)))
  // Models: counted as their family on the list, never by name; how an answer was reached; what asked.
  const { familyOf, minuteRange } = await import('../../server/counts.js')
  const { FEATURES } = await import('../../server/usagelog.js')
  const families = [...Object.keys(SCHEMA.modelFamilies).filter((f) => f !== 'about'), 'other']
  const missing = [...families.flatMap((f) => [`models.${f}`, `agents.model.${f}`]), 'agents.model.default', ...['signin', 'key', 'cloud', 'local', 'builtin'].map((v) => `models.via.${v}`), ...[...FEATURES, 'other'].map((f) => `ai.${f}`)].filter((n) => !NAMES.has(n))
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
  const off = amounts.filter(([, v]) => !['tokenRanges', 'timeRanges', 'wordRanges'].includes(v.ranges) || !v.about).map(([k]) => k)
  const areas = amounts.filter(([k]) => k.startsWith('time.area.')).map(([k]) => k.slice(10))
  ok(off.length === 0 && ['tokens.agents.claude', 'tokens.agents.codex', 'tokens.models', 'time.meetings', 'words.dictated'].every((k) => SCHEMA.amounts[k]) && areas.includes('other'), 'amounts on the list each say what they are and which ranges they go in: tokens, hours of meetings, words dictated, time in each part', { off, areas })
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
const CRASHES = `http://127.0.0.1:${port}/v1/report`
const kits = []
const kitWith = async (name, env, config = {}) => { const k = await startKit(`usage-counts-${name}`, { env: { BRIDGE_COUNTS_WRITE_MS: '100', BRIDGE_COUNTS_FIRST_MS: '300', ...env }, config }); kits.push(k); return k }
// Both of them on a kit: usage stats and crash reports, to the stand-in.
const BOTH = { BRIDGE_COUNTS_URL: URL_, BRIDGE_CRASHES_URL: CRASHES }
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
// A window's crash (POST /api/ui-error), and whether a report of it reached the stand-in (by its
// title: a report's details have the window's earlier errors too).
const crash = (k, message) => k.api('/ui-error', { where: 'Board', message, stack: `TypeError: ${message}\n    at Board (/x.js:1:1)`, url: '/' })
const reported = (message) => got.some((g) => { try { return g.path === '/v1/report' && JSON.parse(g.body).title.includes(message) } catch { return false } })
// Usage stats and crash reports, and whether each is a choice or the default.
const both = async (k) => { const [s, c] = await Promise.all([k.api('/counts'), k.api('/crashes/sending')]); return { share: s.share, chosen: s.chosen, send: c.send, sendChosen: c.chosen } }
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

  ok(!(await dnt.api('/counts/notice')).show, 'and with DO_NOT_TRACK there\'s no notice: nothing is on to say so')

  // On unless turned off: a new install has both on, as defaults rather than choices, and sends
  // nothing (not its first report, not a crash's) until setup's first step has said so. Meanwhile
  // what it counts stays on this computer.
  {
    const fresh = await kitWith('default', BOTH)
    const f0 = await both(fresh)
    const n0 = await fresh.api('/counts/notice')
    await crash(fresh, 'crashed before the notice')
    await wait(2500)
    ok(f0.share === true && f0.chosen === false && f0.send === true && f0.sendChosen === false, 'on unless turned off: a new install has usage stats and crash reports on, as its defaults (not choices)', f0)
    ok(n0.show && n0.stats && n0.crashes && !n0.shown && got.length === 0, 'and before the notice has been shown nothing is sent: no first report, no crash report, nothing', { n0, got: got.map((g) => g.path) })
    const cfg0 = JSON.parse(fs.readFileSync(path.join(fresh.data, 'config.json'), 'utf8'))
    ok(/Nothing is sent until a window of Bridge AI has said so, or a day has passed\. To turn them off: Settings › About & Updates, or BRIDGE_TELEMETRY=0/.test(fresh.log()) && Date.parse(cfg0.counts?.notice?.since) > 0 && cfg0.counts?.share === undefined, 'its log says so as it starts (for a server no window looks at), and when the wait began is kept, with no choice saved', { counts: cfg0.counts, log: fresh.log().slice(-600) })
    await fresh.api('/counts/window', { language: 'fr' })
    ok((await fresh.api('/counts/preview')).report.features.language === 'fr', 'meanwhile it counts on this computer: what a window says is kept for the week')
    const pf = (await fresh.api('/counts/preview')).report
    const allowed = (k, v) => SCHEMA.values[k].includes(v)
    ok(/^macOS \d+\.\d+$|^Windows 1[01]|^[A-Z][a-z]+/.test(pf.osVersion) && typeof pf.chip === 'string' && pf.chip.length > 1 && allowed('memory', pf.memory) && allowed('cores', pf.cores) && allowed('phones', pf.phones) && allowed('computers', pf.computers), 'a report says the system\'s version, the chip\'s family, memory and cores (ranges), and the phones and other computers linked', { osVersion: pf.osVersion, chip: pf.chip, memory: pf.memory, cores: pf.cores, phones: pf.phones, computers: pf.computers })
    ok(Object.entries(pf.features).every(([k, v]) => SCHEMA.features[k]?.values.includes(v)) && pf.features.updateChecks === 'on' && pf.features.relay === 'none' && Array.isArray(pf.agents), 'the features on, each one of the list\'s values, and the agents installed', { features: pf.features, agents: pf.agents })
    await fresh.api('/counts/window', { language: 'de', appearance: 'dark', theme: 'ocean', secret: ['', 'Users', 'priya'].join('/') })
    const pw = (await fresh.api('/counts/preview')).report.features
    ok(pw.language === 'de' && pw.appearance === 'dark' && pw.theme === 'ocean' && !JSON.stringify(pw).includes('priya'), 'a window says its language and look, and nothing else it might send is kept', pw)
    // Setup's first step says so, with what's sent and Turn off.
    const { ctx, p } = await page(b, fresh.url)
    const line = p.locator('.wiz [data-notice="stats"]')
    const said = await until(async () => { const x = await line.innerText().catch(() => ''); return /Usage stats and crash reports are on/.test(x) && x }, 20000)
    const href = await line.locator('a', { hasText: 'What\'s sent' }).getAttribute('href').catch(() => null)
    ok(!!said && /Never what you type, say or open, and no ID/.test(said) && /^https:\/\/github\.com\/sahil1\/bridge\/blob\/main\/PRIVACY\.md#usage-stats-on-unless-you-turn-them-off$/.test(href || '') && await line.locator('button', { hasText: 'Turn off' }).count() === 1, 'setup\'s first step says usage stats and crash reports are on and what they are, with a link to what\'s sent and Turn off', { said, href })
    const n1 = await until(async () => { const n = await fresh.api('/counts/notice'); return n.shown && n })
    ok(!!n1 && n1.show === false, 'shown there, it\'s been said, and put away: no card after setup', n1)
    await p.waitForTimeout(400) // (what just came fades in)
    await shot(p, `${tag}usage-counts-setup`)
    // A new install says so once, the day it happens: a day's report only goes the day after.
    const firstGot = await until(() => got.find((g) => g.path === '/v1/first'), 5000)
    const fr = firstGot ? JSON.parse(firstGot.body) : null
    const kept = path.join(fresh.data, 'telemetry', 'sent', 'first.json')
    ok(!!fr && Object.keys(fr).join() === Object.keys(SCHEMA.firstReport.report).join() && fr.day === new Date().toLocaleDateString('sv') && fr.app && ['arm64', 'x64'].includes(fr.arch) && /^[0-9a-f]{24}$/.test(fr.nonce), 'then, soon after, its first report goes: the day, its version, system and chip, nothing else', fr)
    ok(fs.existsSync(kept) && JSON.parse(fs.readFileSync(kept, 'utf8')).nonce === fr?.nonce, 'and keeps a copy with the reports sent', kept)
    await crash(fresh, 'crashed after the notice')
    ok(!!(await until(() => reported('crashed after the notice'), 5000)) && !reported('crashed before the notice'), 'a crash after that sends its report by itself; the one before the notice never went', got.map((g) => g.path))
    await ctx.close()
    fresh.stop()
    const again = await kitWith('default-again', { ...BOTH, BRIDGE_HOME: fresh.data })
    await wait(1500)
    ok(got.filter((g) => g.path === '/v1/first').length === 1 && !(await again.api('/counts/notice')).show && !/Nothing is sent until/.test(again.log()), 'started again: the first report isn\'t sent twice, and there\'s nothing more to say', got.map((g) => g.path))
    again.stop()
    got.length = 0
  }

  // Turn off in setup's first step: both off, as choices, and nothing sent. (Its first report
  // would wait 20 s here, as a couple of minutes do: time to say no.)
  {
    const k0 = await kitWith('setup-off', { ...BOTH, BRIDGE_COUNTS_FIRST_MS: '20000' })
    const { ctx, p } = await page(b, k0.url)
    const line = p.locator('.wiz [data-notice="stats"]')
    await until(() => line.locator('button', { hasText: 'Turn off' }).isVisible(), 20000)
    await line.locator('button', { hasText: 'Turn off' }).click()
    const off = await until(async () => { const x = await both(k0); return x.share === false && x.chosen && x.send === false && x.sendChosen && x }, 5000)
    const words = await until(async () => { const x = await line.innerText(); return /are off/.test(x) && x }, 5000)
    await crash(k0, 'crashed after Turn off in setup')
    await wait(1500)
    ok(!!off && /Usage stats and crash reports are off/.test(words || '') && /About & Updates/.test(words || '') && !reported('crashed after Turn off in setup') && !got.length, 'Turn off in setup turns both off, as choices, says so and where to turn them on again, and nothing is sent', { off, words, got: got.map((g) => g.path) })
    await p.waitForTimeout(400) // (what just came fades in)
    await shot(p, `${tag}usage-counts-setup-off`)
    await ctx.close()
    k0.stop()
  }

  // A choice made in any version is kept, with nothing to say: off stays off (nothing sent, a
  // crash's report neither), on stays on (sent with no notice, as before).
  {
    const offK = await kitWith('kept-off', BOTH, { setupDone: true, counts: { share: false }, crashReports: { send: false } })
    const onK = await kitWith('kept-on', BOTH, { setupDone: true, counts: { share: true }, crashReports: { send: true } })
    const [o, n] = [await both(offK), await both(onK)]
    const [no, nn] = [await offK.api('/counts/notice'), await onK.api('/counts/notice')]
    await crash(offK, 'crashed with them turned off')
    await crash(onK, 'crashed with them turned on')
    const sentOn = await until(() => reported('crashed with them turned on') && got.some((g) => g.path === '/v1/first'), 5000)
    ok(o.share === false && o.chosen && o.send === false && o.sendChosen && !no.show && !reported('crashed with them turned off'), 'turned off before: still off after the update, with no notice, and a crash sends nothing', { o, no })
    ok(n.share && n.chosen && n.send && n.sendChosen && !nn.show && !!sentOn, 'turned on before: still on, with no notice to wait for, a crash\'s report and the first report sent', { n, nn, got: got.map((g) => g.path) })
    offK.stop(); onK.stop()
    got.length = 0
  }

  // BRIDGE_TELEMETRY=0 (and DO_NOT_TRACK=1, above) keeps both off whatever was chosen, and nothing goes.
  {
    const envK = await kitWith('env-off', { ...BOTH, BRIDGE_TELEMETRY: '0' }, { setupDone: true, counts: { share: true }, crashReports: { send: true } })
    const e = await both(envK)
    const es = await envK.api('/counts')
    await crash(envK, 'crashed with BRIDGE_TELEMETRY=0')
    await wait(1500)
    ok(e.share === false && e.send === false && es.refused === 'BRIDGE_TELEMETRY=0' && !(await envK.api('/counts/notice')).show && !got.length && await envK.api('/counts', { share: true }).then(() => false, () => true) && await envK.api('/crashes/sending', { send: true }).then(() => false, () => true), 'BRIDGE_TELEMETRY=0: both off though they were turned on, no notice, nothing sent, and neither can be turned on', { e, got: got.map((g) => g.path) })
    envK.stop()
  }

  // A server no window has opened yet (on its own, or in Docker): once a day has passed since it
  // first had them on by default, it sends, with no notice shown.
  {
    const headless = await kitWith('headless', BOTH, { setupDone: true, counts: { notice: { since: new Date(Date.now() - 2 * 864e5).toISOString() } } })
    await crash(headless, 'crashed on a server no window looks at')
    const went = await until(() => reported('crashed on a server no window looks at') && got.some((g) => g.path === '/v1/first'), 6000)
    ok(!!went && !(await headless.api('/counts/notice')).shown && !/Nothing is sent until/.test(headless.log()), 'a server no window has opened: a day after it first had them on, a crash\'s report and its first report go, and its log has nothing more to say', got.map((g) => g.path))
    headless.stop()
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
  // A computer from 3.22.1 that never chose (off then): on now, sending nothing until a card has
  // said so, once, with OK, Turn off and what's sent; then a crash sends itself.
  {
    got.length = 0
    const kc = await kitWith('card', BOTH, { name: 'Priya Raman', setupDone: true })
    const c0 = await both(kc)
    const n0 = await kc.api('/counts/notice')
    await crash(kc, 'crashed before the card')
    await wait(1500)
    ok(c0.share && !c0.chosen && c0.send && !c0.sendChosen && n0.show && !n0.shown && !got.length, 'from 3.22.1, never chosen: both on now, as defaults, and nothing sent before the notice', { c0, n0, got: got.map((g) => g.path) })
    const { ctx, p } = await page(b, kc.url)
    const card = p.locator('.stats-notice')
    const said = await until(async () => { const x = await card.innerText().catch(() => ''); return /Usage stats and crash reports are on/.test(x) && x }, 15000)
    const href = await card.locator('a', { hasText: 'What\'s sent' }).getAttribute('href').catch(() => null)
    ok(!!said && /counts and ranges of what's used/.test(said) && /PRIVACY\.md#usage-stats-on-unless-you-turn-them-off$/.test(href || '') && await card.locator('button', { hasText: 'Turn off' }).count() === 1 && await card.locator('button', { hasText: 'OK' }).count() === 1, 'a card says they\'re on and what they are, with OK, Turn off and what\'s sent', { said, href })
    ok(!!(await until(async () => (await kc.api('/counts/notice')).shown, 5000)), 'on screen, it has been said')
    await crash(kc, 'crashed after the card')
    ok(!!(await until(() => reported('crashed after the card'), 5000)) && !reported('crashed before the card'), 'from then on a crash sends its report by itself; the one before never went', got.map((g) => g.path))
    await p.waitForTimeout(400) // (what just came fades in)
    await shot(p, `${tag}usage-counts-card`)
    await card.locator('button', { hasText: 'OK' }).click()
    ok(!!(await until(async () => !(await card.count()) && (await kc.api('/counts/notice')).show === false, 5000)), 'OK puts it away, on this computer and its phones')
    await p.reload()
    await p.locator('.topbar .search-btn').waitFor({ timeout: 15000 }).catch(() => {})
    await p.waitForTimeout(1500)
    const c1 = await both(kc)
    ok(!(await card.count()) && c1.share && !c1.chosen, 'and it isn\'t shown again; they stay on, still as the default', c1)
    // What's on screen says which part of Bridge AI it is (time in each, src/activeTime.js).
    const parts = await p.evaluate(() => [...document.querySelectorAll('[data-area]')].map((e) => e.dataset.area))
    ok(parts.length > 0 && parts.every((a) => AREAS.includes(a)), 'what\'s on screen says which part of Bridge AI it is, each on the list', parts)
    await ctx.close()
    kc.stop()
    got.length = 0
  }
  // Usage stats turned on in 3.22.1 and crash reports never chosen: the card says crash reports
  // only, and its Turn off (on a desktop) turns them off and leaves usage stats on.
  {
    const kp = await kitWith('card-crashes', { ...BOTH, BRIDGE_COUNTS_FIRST_MS: '20000' }, { name: 'Priya Raman', setupDone: true, counts: { share: true } })
    const { ctx, p } = await page(b, kp.url)
    const card = p.locator('.stats-notice')
    const said = await until(async () => { const x = await card.innerText().catch(() => ''); return /Crash reports are on/.test(x) && x }, 15000)
    const href = await card.locator('a', { hasText: 'What\'s sent' }).getAttribute('href').catch(() => null)
    await card.locator('button', { hasText: 'Turn off' }).click()
    const off = await until(async () => { const x = await both(kp); return x.send === false && x.sendChosen && x }, 5000)
    const words = await until(async () => { const x = await card.innerText().catch(() => ''); return /Crash reports are off/.test(x) && x }, 5000)
    await crash(kp, 'crashed after Turn off on the card')
    await wait(1200)
    ok(!!said && !/Usage stats/.test(said) && /crash-reports-on-unless-you-turn-them-off$/.test(href || '') && !!off && off.share && off.chosen && !!words && /turn them on again in Settings › About & Updates › Privacy/.test(words) && !reported('crashed after Turn off on the card'), 'crash reports left to their default: the card says crash reports only, and Turn off turns them off (usage stats stay on, as chosen), says so, and no crash report goes', { said, href, off, words })
    ok(!!(await until(async () => !(await card.count()), 9000)), 'then the card goes by itself')
    await ctx.close()
    kp.stop()
    got.length = 0
  }
  // 3.22.1's offer beside Bridge AI's relay, declined with No thanks (kept in that browser only): a
  // no, saved as one when the window opens, so the card says crash reports only.
  {
    const kd = await kitWith('card-declined', { ...BOTH, BRIDGE_COUNTS_FIRST_MS: '20000' }, { name: 'Priya Raman', setupDone: true })
    const { ctx, p } = await page(b, kd.url, { store: { 'cc-stats-offer-declined': 1 } })
    const card = p.locator('.stats-notice')
    const said = await until(async () => { const x = await card.innerText().catch(() => ''); return /Crash reports are on/.test(x) && x }, 15000)
    const d = await both(kd)
    ok(!!said && !/Usage stats/.test(said) && d.share === false && d.chosen && d.send && !d.sendChosen, '3.22.1\'s No thanks to usage counts is kept as a choice (off), and the card says crash reports only', { said, d })
    await ctx.close()
    kd.stop()
  }
  // On a phone: the card fits, and Turn off turns both off; the phone's Settings has both switches.
  {
    const kph = await kitWith('card-phone', { ...BOTH, BRIDGE_COUNTS_FIRST_MS: '20000' }, { name: 'Priya Raman', setupDone: true })
    const { ctx, p } = await page(b, kph.url, { phone: true, mode: 'dark' })
    const card = p.locator('.stats-notice')
    await until(async () => /Usage stats and crash reports are on/.test(await card.innerText().catch(() => '')), 15000)
    const fits = await p.evaluate(() => { const r = document.querySelector('.stats-notice')?.getBoundingClientRect(); return !!r && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth })
    await p.waitForTimeout(400) // (what just came fades in)
    await shot(p, `${tag}usage-counts-card-phone`)
    await card.locator('button', { hasText: 'Turn off' }).click()
    const off = await until(async () => { const x = await both(kph); return x.share === false && x.chosen && x.send === false && x.sendChosen && x }, 5000)
    const words = await until(async () => { const x = await card.innerText().catch(() => ''); return /Usage stats and crash reports are off/.test(x) && x }, 5000)
    await crash(kph, 'crashed after Turn off on a phone')
    await wait(1200)
    ok(fits && !!off && !!words && !reported('crashed after Turn off on a phone') && !got.length, 'phone: the card fits, and Turn off turns both off, as choices, says so, and nothing is sent', { fits, off, words, got: got.map((g) => g.path) })
    await until(async () => !(await card.count()), 9000)
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'about' } })))
    const text = await until(async () => { const x = await p.locator('.settings').innerText().catch(() => ''); return /Send crash reports by themselves/.test(x) && /Share anonymous usage counts/.test(x) && x }, 10000)
    const boxes = await Promise.all(['Share anonymous usage counts', 'Send crash reports by themselves'].map((l) => p.locator('label', { hasText: l }).locator('input').isChecked().catch(() => null)))
    ok(!!text && (text.match(/On unless you turn it off\./g) || []).length === 2 && boxes.every((x) => x === false), 'the phone\'s Settings › About & Updates has both switches, off now, each saying its default', { boxes, text: String(text).slice(-700) })
    await ctx.close()
    kph.stop()
  }

  // ---------- In the app: Settings › About & Updates ----------
  // Settings › About & Updates, once what it shows has come: want, what that kit should show (the
  // Usage counts section loads by itself, after the rest, so a slow computer shows it later).
  const about = async (kit, want) => {
    const { ctx, p } = await page(b, kit.url)
    await p.locator('.topbar .search-btn').waitFor({ timeout: 15000 }).catch(() => {})
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'about' } })))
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
    const { ctx, text } = await about(dnt, /Off on this computer/)
    ok(/Usage Counts/.test(text) && /Off on this computer: DO_NOT_TRACK is set\./.test(text) && !/Share anonymous usage counts/.test(text), 'DO_NOT_TRACK: a line saying it\'s off, and no switch', text.slice(-400))
    await ctx.close()
  }
  {
    const { ctx, p, text } = await about(later, /Share anonymous usage counts/)
    const box = p.locator('label', { hasText: 'Share anonymous usage counts' }).locator('input')
    ok(/Usage Counts/.test(text) && await box.count() === 1 && !(await box.isChecked()) && /no ID\. On unless you turn it off\./.test(text), 'with an endpoint: the switch, off here, saying it\'s on unless turned off', text.slice(-600))
    // Where they go and what they carry, in a line; all of it under More.
    const line = p.locator('label', { hasText: 'Share anonymous usage counts' }).locator('xpath=following-sibling::p[1]')
    const before = /update channel and its rollout bucket/.test(await line.innerText().catch(() => ''))
    await line.locator('.st-more').click()
    const all = await line.locator('.st-more-text').innerText().catch(() => '')
    ok(/127\.0\.0\.1/.test(text) && !before && /update channel and its rollout bucket/.test(all), 'saying where a report goes, and under More all it carries, its update channel and rollout bucket too', [text.slice(-900), all])
    // In About & Updates' order: the betas, then Privacy (usage counts and crash reports in it), then
    // reporting a problem; the rest under Advanced.
    const heads = await p.evaluate(() => [...document.querySelectorAll('.st-body .st-sec > h4')].filter((h) => !h.closest('.st-adv')).map((h) => h.innerText.trim()))
    const inPrivacy = await p.locator('.st-body [data-setting="privacy"] h5').allInnerTexts()
    ok(JSON.stringify(heads.slice(-3)) === JSON.stringify(['Beta Features', 'Privacy', 'Report a problem or suggest something']) && inPrivacy.map((x) => x.trim()).includes('Usage Counts'), 'Beta Features, then Privacy with Usage Counts in it, then reporting a problem, before Advanced', { heads, inPrivacy })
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
