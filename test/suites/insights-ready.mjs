// Usage and Insights open at once (server/kept.js, insights.js scan, usagestats.js, usage.js,
// myweeks.js both): what was last worked out is given straight away, after Bridge AI starts again too,
// and worked out again behind it. No browser (the page: insights-you.mjs).
//   What's kept: waited for only the first time and when asked to; older than its time, given as it is
//   and worked out again once, however many ask; one that fails leaves the last with why; from another
//   version, cut short or from tomorrow, not shown as it is.
//   The logs: a year of tokens keeps the days whose logs were cleared; numbers from another day have
//   today in them, with nothing yet; Insights' own given before a log is read, and right soon after.
//   What got finished, read from the logs (server/made.js): commits, pull requests and files, each once,
//   and only what a step's own result shows; kept with no name, address or title in it.
//   Someone new (shared/fresh.js). Codex's tokens by the folder each conversation ran in.
//   What's worth knowing (server/insightsyou.js): what was found last given at once after a start too, also
//   when it's from before a holiday, and looked for again behind it.
//   What it cost: every Claude and OpenAI model Bridge AI knows a price of, at that price, also one newer
//   than ccusage's own list; cache writes kept an hour, and fast mode.
//   Your year, over the API: each day your agents worked, yours, meetings and tokens; no folder in it.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { finished, tooled, touch, doneIn, totals } from '../../server/made.js'
import { fresh } from '../../shared/fresh.js'
import { startKit, checks, until, rawFetch, OUT, ROOT } from '../lib/harness.mjs'

const { ok, done } = checks('insights-ready')
const H = 3600000, MIN = 60000, DAY = 24 * H
const day = (t) => new Date(t).toLocaleDateString('en-CA')
const at = (f) => JSON.stringify(pathToFileURL(path.join(ROOT, 'server', f)).href)
const dir = path.join(OUT, `insights-ready-${process.pid}`)
fs.rmSync(dir, { recursive: true, force: true })
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: ${String(e.stack || e.message).split('\n').slice(0, 4).join(' | ')}`) } }
const lines = (f, all) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, `${all.map((l) => JSON.stringify(l)).join('\n')}\n`) }
// An hour of Claude Code in a project: a message, and an answer every four minutes.
const log = (home, project, n, from) => {
  const id = `eeeeeeee-0000-4000-8000-${String(n).padStart(12, '0')}`
  const cwd = path.join(home, 'work', project)
  const iso = (m) => new Date(from + m * MIN).toISOString()
  const f = path.join(home, '.claude', 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'), `${id}.jsonl`)
  lines(f, [{ type: 'user', timestamp: iso(0), cwd, sessionId: id, message: { role: 'user', content: 'Fix the totals' } },
    ...Array.from({ length: 15 }, (_, i) => ({ type: 'assistant', timestamp: iso(4 * (i + 1)), cwd, sessionId: id, requestId: `r${n}-${i}`, version: '2.1.0', message: { id: `m${n}-${i}`, role: 'assistant', model: 'claude-sonnet-4-5', usage: { input_tokens: 1000, output_tokens: 200 }, content: [{ type: 'text', text: 'On it.' }] } }))])
  return f
}
// In a process of its own, with a home and a data folder of its own, as after Bridge AI starts again.
const run = (home, data, code) => {
  const p = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, HOME: home, USERPROFILE: home, BRIDGE_HOME: data }, encoding: 'utf8', timeout: 60000 })
  if (p.status) throw new Error((p.stderr || String(p.error || p.signal)).slice(0, 600))
  return JSON.parse(p.stdout.trim().split('\n').at(-1))
}

await part('what is kept', async () => {
  const data = path.join(dir, 'kept')
  const r = run(dir, data, `
import fs from 'node:fs'; import path from 'node:path'
const { kept } = await import(${at('kept.js')}); const out = {}
const file = path.join(${JSON.stringify(data)}, 'insights', 'x.json')
let n = 0, open = null, fail = false
const gate = () => new Promise((go) => { open = go })
let hold = null
const work = async ({ quiet, last }) => { n++; out.quiet = quiet; out.last = last?.n ?? null; if (hold) await hold; if (fail) throw Object.assign(new Error('no'), { code: 'usageSlow' }); return { n } }
const a = kept('x', work, { ttl: 0 })
const first = await a.get(); out.first = [first.value.n, first.updating, out.quiet, out.last]
out.mode = process.platform === 'win32' ? 0o600 : fs.statSync(file).mode & 0o777
hold = gate()
const again = await Promise.all([a.get(), a.get(), a.get()]); out.again = [...again.map((x) => [x.value.n, x.updating]).flat(), n, out.quiet, out.last]
let forced = false; const f = a.get({ force: true }).then((x) => { forced = x.value.n }); await new Promise((r) => setTimeout(r, 30)); out.waits = forced
hold = null; open(); await f; out.forced = [forced, n]
// Another start: from the disk, before anything's worked out.
hold = gate(); const b = kept('x', work, { ttl: 0 }); const s = await b.get(); out.start = [s.value.n, s.updating]
hold = null; open(); await new Promise((r) => setTimeout(r, 30))
fail = true; const c = kept('x', work, { ttl: 0 }); await c.get(); await new Promise((r) => setTimeout(r, 30)); const m = n; const g = await c.get(); out.failed = [g.value.n, g.updating, g.behind?.code, n - m]
let said = null; try { await c.get({ force: true }) } catch (e) { said = e.code } out.says = said
fail = false; out.back = (await c.get({ force: true })).behind
out.v2 = (await kept('x', work, { ttl: 1e9, v: 2 }).get()).value.n === n
fs.writeFileSync(file, '{"v":2,"at":1,"val'); const k = n; out.cut = (await kept('x', work, { ttl: 1e9, v: 2 }).get()).value.n === k + 1
{ const j = JSON.parse(fs.readFileSync(file)); fs.writeFileSync(file, JSON.stringify({ ...j, zone: 'Mars/Olympus' })); let told = null; const z = kept('x', async (w) => { told = [w.moved, w.last?.n > 0]; return { n: 99 } }, { ttl: 1e9, v: 2 }); const at0 = z.at(); const s = await z.get(); await new Promise((r) => setTimeout(r, 30)); out.moved = [s.value.n === n, s.updating, at0, told, (await z.get()).value.n] }
hold = gate(); fs.rmSync(file); const d = kept('x', work, {}); const now = d.now(); out.now = [now.value, now.updating]; hold = null; open()
console.log(JSON.stringify(out)); process.exit(0)`)
  const is = (k, want, name) => ok(JSON.stringify(r[k]) === JSON.stringify(want), name, r[k])
  is('first', [1, false, false, null], 'the first time is waited for')
  is('mode', 0o600, 'readable by you only')
  is('again', [1, true, 1, true, 1, true, 2, true, 1], 'older than its time: given as it is at once, and worked out again once, however many ask')
  ok(r.waits === false && r.forced[0] === 2 && r.forced[1] === 2, 'Refresh waits for the newer, and joins one already going', [r.waits, r.forced])
  is('start', [2, true], 'after Bridge AI starts again, there at once')
  is('failed', [3, false, 'usageSlow', 0], 'one that fails leaves the last, with why, and isn\'t tried again at every look')
  is('says', 'usageSlow', 'asked for, it says so')
  is('back', null, 'and once it works again, nothing is said')
  ok(r.v2 && r.cut, 'from another version, or cut short: worked out afresh', [r.v2, r.cut])
  is('moved', [true, true, 0, [true, true], 99], 'kept in another time zone: shown, and worked out again at once however new, which is told so')
  is('now', [null, true], 'and what never waits doesn\'t')
})

await part('a year of tokens', async () => {
  const home = path.join(dir, 'home'), data = path.join(dir, 'data')
  const noon = new Date(); noon.setHours(12, 0, 0, 0)
  const old = noon - 40 * DAY, recent = noon - 3 * DAY
  const gone = log(home, 'billing', 1, old); log(home, 'shop', 2, old + 2 * H); const undone = log(home, 'billing', 3, recent); log(home, 'shop', 4, noon - DAY)
  const look = (more = '') => run(home, data, `${more}
const u = await import(${at('usagestats.js')}); const s = await u.usageStats('claude', { force: true })
const of = (d) => s.days.find((x) => x.date === d)?.tokens || 0
const p = Object.fromEntries(s.projects.map((x, i) => [x.name, s.cells.filter((c) => c[1] === i && c[0] === '${day(old)}').reduce((a, c) => a + c[3], 0)]))
console.log(JSON.stringify({ old: of('${day(old)}'), recent: of('${day(recent)}'), p, from: s.tokensFrom, days: s.days.length })); process.exit(0)`)
  const a = look()
  ok(a.old === 36000 && a.recent === 18000 && a.p.billing === 18000 && a.p.shop === 18000, 'read from the logs: each day, by project', a)
  fs.rmSync(gone); fs.rmSync(undone)
  const b = look()
  ok(b.old === 36000 && b.p.billing === 18000 && b.p.shop === 18000 && b.from === day(old), 'a day whose logs were cleared stays as it was kept, once', b)
  ok(b.recent === 0, 'one of the last week is as it\'s read now', b)
  const c = run(home, data, `
import fs from 'node:fs'; import path from 'node:path'
const f = path.join(${JSON.stringify(data)}, 'insights', 'usage-claude.json'); const j = JSON.parse(fs.readFileSync(f)); j.at -= 2 * 864e5; j.value.days = j.value.days.slice(0, -2); fs.writeFileSync(f, JSON.stringify(j))
const u = await import(${at('usagestats.js')}); const t = u.tokensByDay(); const s = await u.usageStats('claude'); console.log(JSON.stringify({ last: s.days.at(-1), n: new Set(s.days.map((d) => d.date)).size === s.days.length, updating: s.updating, at: s.fetchedAt, year: t.days['${day(old)}'] })); process.exit(0)`)
  ok(c.last.date === day(Date.now()) && c.last.tokens === 0 && c.n && c.updating && Date.now() - Date.parse(c.at) > DAY && c.year === 36000, 'kept two days ago: today is in it with nothing yet, and it says when it\'s from and that a newer one is coming', c)
  const d = run(home, data, `
import fs from 'node:fs'; import path from 'node:path'
const u = await import(${at('usage.js')}); await u.usage('claude'); const f = path.join(${JSON.stringify(data)}, 'insights', 'usage-30-claude.json'); const j = JSON.parse(fs.readFileSync(f))
const back = (x) => { const t = new Date(x + 'T12:00'); t.setDate(t.getDate() - 1); return t.toLocaleDateString('en-CA') }
for (const x of [...j.value.daily, j.value.today, j.value.yesterday]) x.date = back(x.date)
j.value.today.tokens = 77; j.value.daily.at(-1).tokens = 77; j.at -= 864e5; fs.writeFileSync(f, JSON.stringify(j))
const v = await (await import(${at('usage.js')} + '?again')).usage('claude'); console.log(JSON.stringify([v.today.date, v.today.tokens, v.yesterday.tokens, v.daily.length, v.updating])); process.exit(0)`)
  ok(JSON.stringify(d) === JSON.stringify([day(Date.now()), 0, 77, 30, true]), 'Usage\'s own thirty days too: yesterday\'s "today" is never shown as today', d)
})

// Kept in UTC, then read 14 hours ahead, where noon is the next day: nothing counted twice, a day long
// cleared still there, and none after today.
await part('another time zone', async () => {
  const home = path.join(dir, 'home3'), data = path.join(dir, 'data3')
  const noon = Math.floor(Date.now() / DAY) * DAY + 12 * H
  const cleared = log(home, 'billing', 1, noon - 60 * DAY); log(home, 'billing', 2, noon - 40 * DAY); log(home, 'billing', 3, noon - 20 * DAY)
  const look = (tz) => run(home, data, `process.env.TZ = ${JSON.stringify(tz)}
const u = await import(${at('usagestats.js')}); const s = await u.usageStats('claude', { force: true }); const i = await import(${at('insights.js')}); const g = await i.scan({ last: true })
for (let k = 0; k < 200 && i.updating(); k++) await new Promise((go) => setTimeout(go, 25))
const d = (await i.scan({ last: true })).value.daily.filter((x) => x.hours).map((x) => x.date)
console.log(JSON.stringify({ all: s.days.filter((x) => x.tokens).map((x) => [x.date, x.tokens]), last: s.days.at(-1).date === new Date().toLocaleDateString('en-CA'), d })); process.exit(0)`)
  const iso = (n) => new Date(noon - n * DAY).toISOString().slice(0, 10)
  const a = look('UTC')
  fs.rmSync(cleared)
  const b = look('Pacific/Kiritimati')
  ok(JSON.stringify(a.all) === JSON.stringify([[iso(60), 18000], [iso(40), 18000], [iso(20), 18000]]) && a.d.join() === iso(20), 'at home: each on its day', a)
  ok(JSON.stringify(b.all) === JSON.stringify([[iso(60), 18000], [iso(39), 18000], [iso(19), 18000]]) && b.last, 'fourteen hours ahead: those still there on that zone\'s days, once, and the cleared one kept', b)
  ok(b.d.join() === iso(19), 'and Insights\' days are that zone\'s, however new what was kept', b.d)
})

await part('Insights before a log is read', async () => {
  const home = path.join(dir, 'home2'), data = path.join(dir, 'data2')
  log(home, 'billing', 1, Date.now() - 3 * DAY)
  const first = run(home, data, `const i = await import(${at('insights.js')}); const s = await i.scan({ last: true }); console.log(JSON.stringify([s.value.totals.sessions, i.updating()])); process.exit(0)`)
  ok(first[0] === 1 && !first[1], 'the first time, read', first)
  log(home, 'billing', 2, Date.now() - 2 * DAY)
  const f = path.join(data, 'insights', 'stats.json')
  const j = JSON.parse(fs.readFileSync(f)); j.at -= H; fs.writeFileSync(f, JSON.stringify(j))
  const r = run(home, data, `const i = await import(${at('insights.js')}); const w = await import(${at('myweeks.js')})
const s = await i.scan({ last: true }); const a = [s.value.totals.sessions, i.updating()]; const b = await w.both(Date.now(), { soon: true }); const u = w.updating()
for (let k = 0; k < 200 && w.updating(); k++) await new Promise((go) => setTimeout(go, 25))
console.log(JSON.stringify({ a, soon: !!b.last && u, then: (await i.scan({ last: true })).value.totals.sessions })); process.exit(0)`)
  ok(r.a[0] === 1 && r.a[1] && r.soon, 'after that, as it was, with the logs being read behind it', r)
  ok(r.then === 2, 'and right once they are', r)
  ok(process.platform === 'win32' || (fs.statSync(f).mode & 0o777) === 0o600, 'readable by you only')
})

await part('what got finished', async () => {
  const kinds = (cmd, out) => finished(cmd, out, 't1').map((x) => x[0]).join('')
  const PR = 'https://github.com/acme/billing/pull/12'
  const said = '[main 1a2b3c4] Fix the totals\n 2 files changed, 5 insertions(+)'
  const yes = [
    ['git add -A && git commit -m "Fix the totals"', said, 'c'], ['git -C "/work/a b" commit -m x', said, 'c'], ['git commit -qm x', '', 'c'],
    ['git commit -m "$(cat <<\'EOF\'\nRun gh pr merge 4 later\nEOF\n)"', said, 'c'],
    ['git push -u origin fix && gh pr create --title "Fix" --body "x"', `Creating pull request\n${PR}`, 'o'],
    ['gh pr merge 12 --squash', '', 'm'], ['gh pr merge 12 --squash; git pull', '✓ Squashed and merged pull request #12', 'm'],
  ]
  for (const [cmd, out, want] of yes) ok(kinds(cmd, out) === want, `counted: ${cmd.split('\n')[0].slice(0, 60)}`, kinds(cmd, out))
  const no = [
    ['git commit --amend --no-edit', said], ['git commit -m x', 'nothing to commit, working tree clean'], ['git commit -m x', 'husky - pre-commit hook exited with code 1 (error)'],
    ['echo "git commit -m x"', 'git commit -m x'], ['cat > a.sh <<\'EOF\'\ngit commit -m x\nEOF', said], ['git log --grep commit', said],
    ['gh pr create --title x', `a pull request for branch "fix" already exists:\n${PR}`], ['gh pr create --title x', ''], ['gh pr view 12', PR],
    ['gh pr merge 12 --auto --squash', ''], ['gh pr merge 12', 'Pull request is not mergeable'], ['gh pr merge 12 --squash; git pull', 'Already up to date.'],
  ]
  for (const [cmd, out] of no) ok(kinds(cmd, out) === '', `not counted: ${cmd.split('\n')[0].slice(0, 60)} (${out.split('\n')[0].slice(0, 44) || 'said nothing'})`, kinds(cmd, out))
  ok(tooled('mcp__github__create_pull_request', `{"html_url":"${PR}"}`, 't')[0]?.[0] === 'o' && tooled('mcp__github__merge_pull_request', '{"merged": true}', 't')[0]?.[0] === 'm' && !tooled('mcp__github__merge_pull_request', '{"merged": false}', 't').length, 'and through GitHub\'s own tools')
  // The same work in two logs, two copies of a project, two days.
  const S = (cwd, made, files, halted = {}) => { const x = { cwd, made: { c: {}, o: {}, m: {}, ...made }, touched: {}, halted }; for (const [f, at] of files) touch(x, f, at); return x }
  const all = [S('/w/billing', { c: { aaa: 10, bbb: 300 }, m: { '#12': 11 } }, [['/w/billing/a.js', 10], ['b.js', 11], ['/w/billing/a.js', 300]], { 10: 2 }), S('/w/billing-2', { c: { aaa: 12 }, m: { '#12': 12 } }, [['/w/billing-2/a.js', 12]]), S('/w/site', { m: { '#12': 13 } }, [['/elsewhere/x.md', 13]])]
  const of = (c) => (c === '/w/site' ? 'site' : 'billing')
  const d = doneIn(all, [0, 288, 576], of)
  ok(JSON.stringify(totals(d)) === JSON.stringify({ opened: 0, merged: 2, commits: 2, files: 3, stopped: 2 }), 'each once, however many logs, copies or days it\'s in', totals(d))
  ok(d.commits.join() === '1,1' && d.places.billing.join() === '0,1,2,2,2' && d.places.site.join() === '0,1,0,1,0', 'each on its day and in its project', d)
  ok(doneIn([...all, { cwd: '/w/site' }], [0, 288, 576], of) === null, 'with some read by an older Bridge AI: not known yet, rather than too few')
  ok(!/a\.js|b\.js|x\.md|elsewhere/.test(JSON.stringify(all.map((x) => x.touched))), 'and no file\'s name kept')
})

await part('someone new', async () => {
  const w = (ms) => ({ agents: { ms } })
  const you = (x) => ({ year: { agents: x.days || {} }, last: w(x.last || 0), now: w(x.now || 0), weeks: x.weeks || [] })
  ok(fresh(you({})) === 'none' && fresh(you({ days: { a: 1 }, now: H })) === 'few' && fresh(you({ days: { a: 1, b: 1, c: 1 }, now: H })) === null && fresh(you({ days: { a: 1 }, last: H })) === null, 'someone new: nothing yet, a day or two, and no longer new')
})

// Codex's tokens are ccusage's by day, shared out to the folders its conversations ran in.
await part('Codex by folder', async () => {
  const home = path.join(dir, 'home4'), data = path.join(dir, 'data4')
  const noon = new Date(); noon.setHours(12, 0, 0, 0)
  const codex = (n, cwd, from, tokens) => {
    const id = `eeeeeeee-0000-4000-8000-${String(n).padStart(12, '0')}`
    const d = new Date(from), iso = (m) => new Date(from + m * MIN).toISOString()
    const f = path.join(home, '.codex', 'sessions', String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0'), `rollout-${day(from)}T12-00-00-${id}.jsonl`)
    const use = { input_tokens: tokens - 100, cached_input_tokens: 0, output_tokens: 100, reasoning_output_tokens: 0, total_tokens: tokens }
    lines(f, [{ timestamp: iso(0), type: 'session_meta', payload: { id, timestamp: iso(0), ...(cwd ? { cwd } : {}) } }, { timestamp: iso(1), type: 'turn_context', payload: { ...(cwd ? { cwd } : {}), model: 'gpt-5.2-codex' } },
      { timestamp: iso(2), type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: use, last_token_usage: use } } }])
  }
  const shop = path.join(home, 'work', 'shop')
  codex(1, shop, noon - 3 * DAY, 30000); codex(2, path.join(home, 'work', 'billing'), noon - 3 * DAY, 10000); codex(3, null, noon - 2 * DAY, 5000)
  log(home, 'shop', 9, noon - 3 * DAY)
  const r = run(home, data, `const u = await import(${at('usagestats.js')}); const of = (s) => ({ days: s.days.reduce((a, d) => a + d.tokens, 0), cells: Math.round(s.cells.reduce((a, c) => a + c[3], 0)), p: Object.fromEntries(s.projects.map((x, i) => [x.name, Math.round(s.cells.filter((c) => c[1] === i).reduce((a, c) => a + c[3], 0))])) })
console.log(JSON.stringify({ codex: of(await u.usageStats('codex', { force: true })), all: of(await u.usageStats('all', { force: true })) })); process.exit(0)`)
  ok(r.codex.days === 45000 && r.codex.cells === 45000 && r.codex.p.shop === 30000 && r.codex.p.billing === 10000 && r.codex.p[''] === 5000 && Object.keys(r.codex.p).length === 3, 'each folder its own, and one no log names a folder of on its own; adding up to the days\'', r.codex)
  ok(r.all.cells === r.all.days && r.all.p.shop === 48000 && !Object.keys(r.all.p).some((k) => /codex/i.test(k)), 'with Claude Code: a folder both worked in is one project, and none is called Codex', r.all)
})

// ccusage's own list doesn't have a model newer than it (Opus 5.6 came to $0.00): it's given Bridge AI's.
await part('what each model cost', async () => {
  const home = path.join(dir, 'home5'), data = path.join(dir, 'data5')
  const cat = JSON.parse(fs.readFileSync(path.join(ROOT, 'shared', 'model-catalog.json'), 'utf8'))
  const noon = new Date(); noon.setHours(12, 0, 0, 0)
  const N = 10000, cwd = path.join(home, 'work', 'shop'), t = noon - 2 * DAY, iso = (s) => new Date(t + s * 1000).toISOString()
  const none = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
  const claude = [...Object.keys(cat.prices.anthropic), 'claude-made-up-9'], openai = [...Object.keys(cat.prices.openai), 'gpt-made-up-9']
  // Claude Code: each model read, written, read from the cache, and written to it for five minutes and an hour.
  const id = 'eeeeeeee-0000-4000-8000-0000000000c5'
  const said = (m, n, usage) => ({ type: 'assistant', timestamp: iso(n), cwd, sessionId: id, requestId: `r${n}`, version: '2.1.0', message: { id: `m${n}`, role: 'assistant', model: m, usage: { ...none, ...usage } } })
  lines(path.join(home, '.claude', 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'), `${id}.jsonl`), [...claude.map((m, i) => said(m, i, { input_tokens: N, output_tokens: N, cache_read_input_tokens: N, cache_creation_input_tokens: 2 * N, cache_creation: { ephemeral_5m_input_tokens: N, ephemeral_1h_input_tokens: N } })), said('claude-opus-5-6', 900, { input_tokens: N, speed: 'fast' })])
  // Codex: each model on a day of its own (ccusage gives Codex's cost by the day).
  const days = {}
  openai.forEach((m, i) => {
    const d = noon - (i + 1) * DAY, u = { input_tokens: 2 * N, cached_input_tokens: N, output_tokens: N, reasoning_output_tokens: 0, total_tokens: 3 * N }, sid = `eeeeeeee-0000-4000-9000-${String(i).padStart(12, '0')}`, on = (s) => new Date(d + s * 1000).toISOString()
    days[day(d)] = m
    lines(path.join(home, '.codex', 'sessions', ...day(d).split('-'), `rollout-${day(d)}T12-00-00-${sid}.jsonl`), [{ timestamp: on(0), type: 'session_meta', payload: { id: sid, cwd } }, { timestamp: on(1), type: 'turn_context', payload: { cwd, model: m } }, { timestamp: on(2), type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: u, last_token_usage: u } } }])
  })
  const r = run(home, data, `const { ccusage } = await import(${at('ccusage.js')}); const c = await ccusage(['claude', 'daily', '--breakdown']), x = await ccusage(['codex', 'daily', '--breakdown'])
const u = await import(${at('usagestats.js')}); const s = await u.usageStats('claude', { force: true })
console.log(JSON.stringify({ claude: Object.fromEntries(c.daily.flatMap((d) => d.modelBreakdowns).map((b) => [b.modelName, b.cost])), codex: Object.fromEntries(x.daily.map((d) => [d.date, d.costUSD])), page: s.cells.filter((k) => /Opus 5\\.6/.test(s.models[k[2]])).reduce((a, k) => a + k[4], 0) })); process.exit(0)`)
  const near = (a, b) => Math.abs(a - b) < 1e-6
  const want = ([i, o, c], cached = false) => ((i + o + c + (cached ? i * 1.25 + i * 2 : 0)) * N) / 1e6
  const off = Object.entries(cat.prices.anthropic).filter(([m, p]) => !near(r.claude[m], want(p, true))).map(([m, p]) => [m, r.claude[m], want(p, true)])
  ok(!off.length && claude.length > 20, 'every Claude model at its price, with what it wrote to its cache for five minutes and for an hour', off)
  ok(near(r.claude['claude-opus-5-6-fast'], (4 * 2 * N) / 1e6), 'fast mode at twice the price', r.claude['claude-opus-5-6-fast'])
  const offX = Object.entries(days).filter(([d, m]) => cat.prices.openai[m] && !near(r.codex[d], want(cat.prices.openai[m]))).map(([d, m]) => [m, r.codex[d], want(cat.prices.openai[m])])
  ok(!offX.length && openai.length > 10, 'every OpenAI model Codex can be on at its price', offX)
  ok(r.claude['claude-made-up-9'] === 0 && r.codex[Object.keys(days).find((d) => days[d] === 'gpt-made-up-9')] === 0, 'one nobody knows the price of is given none')
  ok(near(r.page, want(cat.prices.anthropic['claude-opus-5-6'], true)), 'and Usage has what Opus 5.6 cost', r.page)
  const f = path.join(data, 'insights', 'ccusage.json')
  ok(process.platform === 'win32' || (fs.statSync(f).mode & 0o777) === 0o600, 'the prices it was given are in the data folder, readable by you only')
})

await part('no work week', async () => {
  const at = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8')
  const files = ['server', 'shared', 'src/components/insights', 'src/components/meetings', 'src/demo'].flatMap((d) => fs.readdirSync(path.join(ROOT, d)).filter((f) => /^(?:insights|insightsyou|my\w+|made|fresh|findings|findread|written|says|evidence|Findings|report\w*|Report|Write|you|Overview\w*|Insights|ShareCard|YearMap|week|coach|charts|parts)\.jsx?$/.test(f)).map((f) => `${d}/${f}`))
  const bad = files.filter((f) => /workWeek|work week|working week|week left|hours left|of your week|\b\d\d-hour/i.test(at(f).replace(/Never [^.\n]*(?:working week|score)[^.\n]*\./gi, ''))) // (what the report is told not to do, and a comment that says so)
  ok(files.length > 23 && !bad.length, 'nothing in Insights measures your hours against a week of work', { bad, files: files.length })
})

await part('your year', async () => {
  const noon = new Date(); noon.setHours(12, 0, 0, 0)
  const d = [noon - 9 * DAY, noon - 8 * DAY, noon - 60 * DAY]
  const kit = await startKit('insights-ready', { window: true, config: { meetings: { insights: true } }, env: ({ home, data, bin }) => {
    // (ccusage runs on node, which a kit's PATH doesn't have.)
    process.platform === 'win32' ? fs.writeFileSync(path.join(bin, 'node.cmd'), `@"${process.execPath}" %*\r\n`) : fs.symlinkSync(process.execPath, path.join(bin, 'node'))
    d.forEach((t, i) => log(home, 'acme-billing', i + 1, t))
    const m = path.join(data, 'meetings', 'm1'); fs.mkdirSync(m, { recursive: true })
    fs.writeFileSync(path.join(m, 'meeting.json'), JSON.stringify({ id: 'm1', title: 'Pricing review', status: 'done', kind: 'general', startedAt: new Date(d[0]).toISOString(), endedAt: new Date(d[0] + 30 * MIN).toISOString(), seconds: 1800, call: 'on', hasSummary: true }))
    return {}
  } })
  // As Bridge AI's page asks: its cookie and no key.
  const page = async (p) => (await rawFetch(`${kit.url}/api${p}`, { headers: { cookie: `${kit.cookie.name}=${kit.cookie.value}` } })).json()
  try {
    const got = async () => (await page('/insights/you')).year
    const y = await until(async () => { const x = await got(); return x.agents[day(d[0])] && Object.keys(x.tokens).length >= 3 && x }, 20000) || await got()
    ok(y.agents[day(d[0])] === H && y.agents[day(d[1])] === H, 'each day your agents worked, from the weeks kept', y.agents)
    ok(y.tokens[day(d[2])] === 18000 && y.tokens[day(d[0])] === 18000, 'tokens as far back as the logs go', y.tokens)
    ok(y.meetings?.[day(d[0])] === 30 * MIN, 'and meetings', y.meetings)
    ok(!/acme|Pricing|work/.test(JSON.stringify(y)), 'no project, folder or title in it')
    ok(!/workWeek|"left"/.test(JSON.stringify(await page('/insights/you'))) && !/workWeek|"left"/.test(JSON.stringify(await page('/insights'))), 'and no work week, or what\'s left of one, in any answer')
    // What's worth knowing: the first time, once the logs are read; then as it was, after a start too.
    const first = await until(async () => { const x = await page('/insights/findings'); return x.list && !x.updating && x }, 20000)
    ok(first && Array.isArray(first.list) && first.basis.sessions === 2 && first.basis.meetings === 1, 'what\'s worth knowing: worked out, from the last 30 days alone', first)
    const f = path.join(kit.data, 'insights', 'findings.json')
    await kit.restart(() => {
      const j = JSON.parse(fs.readFileSync(f, 'utf8'))
      j.at -= 40 * DAY; j.list = [{ id: 'long', key: 'long', tab: 'usage', weight: 90, n: 7, rest: 20, share: 0.5, each: 9, other: 1, packed: 9, open: 0, one: { sid: 'x', replies: 5, packed: 2, at: new Date().toISOString() }, line: [[1, 1]], from: [] }]
      fs.writeFileSync(f, JSON.stringify(j))
      const st = path.join(kit.data, 'insights', 'stats.json'); const k = JSON.parse(fs.readFileSync(st, 'utf8')); k.at -= 40 * DAY; fs.writeFileSync(st, JSON.stringify(k))
    })
    const t0 = performance.now(); const again = await page('/insights/findings'); const took = Math.round(performance.now() - t0)
    ok(again.list?.[0]?.id === 'long' && again.updating && took < 500, `after a start, and forty days on: what was found last at once (${took} ms), and it says it's looking again`, again)
    ok(!!(await until(async () => { const x = await page('/insights/findings'); return !x.updating && x.list && !x.list.length }, 20000)), 'and what\'s so now, once the logs are read again', await page('/insights/findings'))
    const t = performance.now(); await page('/insights/you'); await kit.api('/usage/all/stats'); await kit.api('/insights')
    const ms = Math.round(performance.now() - t)
    ok(ms < 1500, `asked again, all three pages' numbers are there at once (${ms} ms)`)
  } finally { await kit.stop?.() }
})
fs.rmSync(dir, { recursive: true, force: true })
done()
