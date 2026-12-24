// Quiet agents under Earlier (server/settled.js), with the stand-in Claude Code:
//   what's Done and unread stays so when Bridge AI restarts, and what was read or cleared stays read;
//   each agent says when something last happened on it, from its conversation's own time;
//   one settles when you say so, after its days with nothing new, or once its pull request is merged,
//   and never while it works, asks, has a message waiting or is on a routine's run;
//   it comes back with anything new, and when its snooze is over; opening it to read doesn't.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { make as makeSettled } from '../../server/settled.js'
import { startKit, checks, until, sleep, TEST } from '../lib/harness.mjs'

const { ok, done } = checks('settled')
const kit = await startKit('settled', { env: { BRIDGE_SETTLE_LOOKING_MS: '1500', BRIDGE_SETTLE_ROUND_MS: '1500', BRIDGE_SETTLE_PR_MS: '1000', BRIDGE_SETTLE_MERGED_MS: '1000' } })
for (const n of ['claude', 'gh']) kit.program(n, fs.readFileSync(path.join(TEST, 'stand-ins', `${n}.cjs`), 'utf8'))
const enc = encodeURIComponent
const DAY = 864e5
const work = (n) => { const d = path.join(kit.home, 'work', n); fs.mkdirSync(d, { recursive: true }); return d }
const fleet = async () => (await kit.api('/fleet?all=1')).agents
const named = async (n) => (await fleet()).find((a) => path.basename(a.cwd || '') === n)
const launch = async (n, prompt = 'busy 1 1') => (await kit.api('/agents/launch', { kind: 'claude', cwd: work(n), label: n, newSpace: n, prompt })).paneId
const is = (n, pred, ms = 30000) => until(async () => { const a = await named(n); return a && pred(a) ? a : null }, ms, 250)
const settle = async (n, on = true) => kit.api(`/agents/${enc((await named(n)).paneId)}/settle`, { settled: on })
const snooze = async (n, until) => kit.api(`/agents/${enc((await named(n)).paneId)}/snooze`, { until })
const refused = async (p) => { try { await p; return null } catch (e) { return e } }
const read = async (n) => kit.api(`/agents/${enc((await named(n)).paneId)}/focus`, {})
const say = async (n, text) => kit.api(`/agents/${enc((await named(n)).paneId)}/prompt`, { text })
const kept = () => { try { return JSON.parse(fs.readFileSync(path.join(kit.data, 'settled.json'), 'utf8')) } catch { return null } }
// Every time in a conversation's log moved back this many days.
const logs = (dir) => fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.jsonl')).map((f) => path.join(dir, f))
const age = (sessionId, days) => {
  for (const f of logs(path.join(kit.home, '.claude', 'projects')).filter((x) => path.basename(x).startsWith(sessionId))) {
    fs.writeFileSync(f, fs.readFileSync(f, 'utf8').split('\n').map((l) => l.replace(/"timestamp":"([^"]+)"/g, (_, t) => `"timestamp":"${new Date(Date.parse(t) - days * DAY).toISOString()}"`)).join('\n'))
  }
}
// And when you were last on each: forgotten.
const away = () => fs.rmSync(path.join(kit.data, 'cache', 'engaged.json'), { force: true })
const upAgain = () => until(async () => (await fleet()).length && (await fleet()).every((a) => !a.reopening), 60000, 300)

// ---------- what holds one in sight, and what brings it back (settled.js on its own) ----------
{
  let now = Date.parse('2026-05-01T12:00:00Z')
  const file = path.join(kit.dir, 'alone.json')
  const with_ = {}
  const at = { said: now, you: 0, sent: 0 }
  const ctx = { days: () => with_.days ?? 3, said: () => at.said, you: () => at.you, sent: () => at.sent, started: () => at.said, began: () => at.said, queued: () => !!with_.queued, routine: () => !!with_.routine, task: () => !!with_.task, front: () => !!with_.front, needs: () => !!with_.needs, quiet: () => !!with_.quiet, pr: async () => null, agent: async () => null }
  const fresh = () => { fs.rmSync(file, { force: true }); for (const k of Object.keys(with_)) delete with_[k]; at.you = at.sent = 0; now = Date.parse('2026-05-01T12:00:00Z'); at.said = now; return makeSettled(ctx, { file, now: () => now }) }
  const agent = (more = {}) => ({ paneId: 'p1', kind: 'claude', cwd: '/w', sessionId: 'aaaaaaaa', status: 'idle', seq: 1, ...more })
  const look = (s, more) => { const a = agent(more); s.decorate([a]); return !!(a.settled || a.snoozed) }
  let s = fresh()
  now += 3 * DAY - 1000
  ok(!look(s), 'just short of its days: in sight')
  now += 2000
  ok(look(s), 'its days over: under Earlier')
  for (const [name, more, w] of [['working', { status: 'working' }], ['asking', { status: 'blocked' }], ['done and unread', { status: 'done' }], ['a subagent or shell of its own running', { subagents: { running: 1 } }], ['Chief of Staff', { chief: true }], ['its sign-in ended', { signIn: { account: 'x' } }], ['a message waiting', {}, 'queued'], ['a routine on it', {}, 'routine'], ['on a task for Chief of Staff', {}, 'task'], ['open in front', {}, 'front'], ['stopped at its limit', {}, 'needs']]) {
    s = fresh()
    if (w) with_[w] = true
    now += 9 * DAY
    ok(!look(s, more), `${name}: never by itself`)
  }
  s = fresh(); s.pin('win', ['p1']); now += 9 * DAY
  ok(!look(s), 'its tab pinned: never by itself'); s.pin('win', [])
  ok(look(s), 'and unpinned: it does')
  s = fresh(); at.you = now + 2 * DAY; now += 4 * DAY
  ok(!look(s), 'you were on it two days ago: not yet')
  const wakes = [['a question', { status: 'blocked' }], ['work', { status: 'working' }], ['an error (its sign-in ended)', { signIn: { account: 'x' } }], ['its program ended', { gone: true }], ['a message held for it', {}, () => { with_.queued = true }], ['a message sent to it', {}, () => { at.sent = now + 5 }], ['anything new in its conversation', {}, () => { at.said = now + 5 }]]
  for (const [name, more, set] of wakes) for (const how of ['settle', 'snooze']) {
    s = fresh()
    s[how](agent(), now + DAY)
    now += 1000
    const hid = look(s)
    set?.(); now += 6000
    ok(hid && !look(s, more), `${how === 'settle' ? 'settled' : 'snoozed'}: ${name} brings it back`)
    if (set) { for (const k of Object.keys(with_)) delete with_[k]; now += 2 * DAY; ok(!look(s), 'and its days count again from then') }
  }
  s = fresh(); s.settle(agent())
  const again = makeSettled(ctx, { file, now: () => now })
  ok(look(again, { paneId: 'p9' }), 'on another pane after it was resumed: still under Earlier')
  ok(!look(again, { sessionId: 'bbbbbbbb' }), 'another conversation in its pane: not')
  s = fresh(); s.settle(agent({ sessionId: null })); ok(look(s, { sessionId: 'cccccccc' }), 'settled before its conversation had an id: kept by it once it has')
  with_.quiet = true; at.said = now + 1; now += 6000; ok(look(s, { sessionId: 'cccccccc', status: 'idle' }), 'its session tidied by Bridge AI: not news')
}

try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/agents/catalog')
  for (const n of ['unread', 'read', 'cleared', 'mine']) await launch(n)
  for (const n of ['unread', 'read', 'cleared', 'mine']) ok(!!(await is(n, (a) => a.status === 'done')), `${n}: finished, and Done`)

  // ---------- a state you can trust ----------
  await read('read'); await read('mine')
  ok((await named('read')).status === 'idle', 'read: not Done any more')
  const pane = (await named('cleared')).paneId
  const its = (await kit.api('/needs-you')).items.find((i) => i.paneId === pane)
  ok(!!its, 'cleared: in Needs You as finished work')
  if (its) await kit.api('/needs-you/clear', { id: its.id })
  ok((await named('cleared')).status === 'idle', 'cleared there: not Done in the fleet either')
  const was = (await kit.api('/needs-you')).items.map((i) => [i.paneId, i.since]).sort()

  // ---------- when something last happened ----------
  const m = await named('mine')
  ok(Math.abs(Date.now() - Date.parse(m.activity)) < 120_000, 'each says when something last happened on it', m.activity)
  await sleep(2500) // (kept a moment after)
  const ids = Object.fromEntries((await fleet()).map((a) => [path.basename(a.cwd || ''), a.sessionId]))
  await kit.restart(() => { for (const f of ['read', 'mine']) { const id = ids[f]; if (id) age(id, f === 'read' ? 5 : 2) } away() })
  await upAgain()
  ok((await is('unread', (a) => a.status === 'done'))?.status === 'done', 'restarted: what you had not read is still Done')
  ok((await is('read', (a) => a.status !== 'unknown'))?.status === 'idle' && (await named('cleared')).status === 'idle', 'and what you had read or cleared is not')
  const nowNeeds = (await kit.api('/needs-you')).items.map((i) => [i.paneId, i.since]).sort()
  ok(was.length === 1 && JSON.stringify(nowNeeds) === JSON.stringify(was), 'Needs You is as it was, since when it was', { was, nowNeeds })
  const old = await named('mine')
  ok(Math.abs(Date.now() - 2 * DAY - Date.parse(old.activity)) < 180_000, 'its log is two days old: so is its last activity, restart or not', old.activity)

  // ---------- by itself, after its days ----------
  ok((await is('read', (a) => a.settled))?.settled?.by === 'quiet', 'read, and nothing for five days: settled by itself')
  ok(!(await named('mine')).settled, 'two days: not yet')
  await kit.api('/settings', { settleAfter: 1 }, 'PATCH')
  ok(!!(await is('mine', (a) => a.settled)), 'with one day in Settings, that one too')
  await kit.api('/settings', { settleAfter: 0 }, 'PATCH')
  ok(!!(await is('mine', (a) => !a.settled)) && !!(await is('read', (a) => !a.settled)), 'Never: none is by itself, and those that were are back')
  await kit.api('/settings', { settleAfter: 3 }, 'PATCH')
  ok(!!(await is('read', (a) => a.settled)), 'three days again: the five day old one is')
  const paneBefore = (await named('read')).paneId
  ok(Object.keys(kept()?.settled || {}).includes((await named('read')).sessionId), 'kept by its conversation')
  await kit.api(`/agents/${enc(paneBefore)}/transcript`)
  await read('read')
  await sleep(1500)
  ok(!!(await named('read')).settled, 'opened to read: still there')
  await say('read', 'busy 1 1')
  ok(!!(await is('read', (a) => !a.settled)), 'written to: back')

  // ---------- you say so ----------
  await settle('mine')
  ok((await named('mine')).settled?.by === 'you', 'Settle: under Earlier')
  await settle('mine', false)
  ok(!(await named('mine')).settled, 'and back again (Undo)')
  await sleep(1000)
  await settle('unread')
  const u = await named('unread')
  ok(!!u.settled && u.status === 'idle', 'Done, and settled by you: seen, and under Earlier', [u.status, u.settled])
  ok(!(await kit.api('/needs-you')).items.some((i) => i.paneId === u.paneId), 'and out of Needs You')
  await launch('busy', 'busy 8')
  await is('busy', (a) => a.status === 'working')
  const w = await refused(settle('busy'))
  ok(w?.status === 409 && /It's working/.test(w.message), 'not while it works, and it says so', w?.message)
  await launch('asks', 'ask npm run deploy')
  await is('asks', (a) => a.status === 'blocked')
  const q = await refused(settle('asks'))
  ok(q?.status === 409 && /waiting on you/.test(q.message), 'nor while it asks you something', q?.message)

  // ---------- snooze ----------
  await snooze('cleared', new Date(Date.now() + 4000).toISOString())
  ok(!!(await named('cleared')).snoozed?.until && !(await named('cleared')).settled, 'Snooze: hidden until its time')
  ok(!!(await is('cleared', (a) => !a.snoozed, 10000)), 'and back once it comes')
  ok((await refused(snooze('cleared', new Date(Date.now() - 1000).toISOString())))?.status === 400, 'a time that has passed is refused')
  await snooze('cleared', new Date(Date.now() + DAY).toISOString())
  await kit.restart()
  await upAgain()
  ok(!!(await is('cleared', (a) => a.status !== 'unknown'))?.snoozed, 'kept through a restart')
  await say('cleared', 'and now?')
  ok(!!(await is('cleared', (a) => !a.snoozed)), 'a message to it brings it back early')

  // ---------- its pull request merged ----------
  const git = (cwd, ...args) => spawnSync('git', ['-C', cwd, '-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], { encoding: 'utf8' })
  const repo = work('repo')
  git(repo, 'init', '-q', '-b', 'main'); git(repo, 'commit', '-q', '--allow-empty', '-m', 'one'); git(repo, 'remote', 'add', 'origin', 'https://github.com/acme/app.git'); git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD'); git(repo, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main'); git(repo, 'checkout', '-q', '-b', 'fix-cart')
  await launch('repo')
  await is('repo', (a) => a.status === 'done')
  const hubFile = path.join(kit.home, 'gh-github.json')
  const hub = (state, mergedAt) => fs.writeFileSync(hubFile, JSON.stringify({ repos: { 'acme/app': { prs: [{ number: 7, title: 'Fix the cart', state, url: 'https://github.com/acme/app/pull/7', headRefName: 'fix-cart', isDraft: false, statusCheckRollup: [], mergedAt }] } } }))
  hub('MERGED', new Date().toISOString())
  await sleep(4000)
  ok(!(await named('repo')).settled, 'merged, but Done and not read yet: in sight')
  await read('repo')
  const r = await is('repo', (a) => a.settled, 20000)
  ok(r?.settled?.by === 'merged' && r.settled.pr === 7, 'read, idle and its pull request merged: settled', r?.settled)
  await settle('repo', false)
  await sleep(5000)
  ok(!(await named('repo')).settled, 'brought back: the same pull request doesn\'t settle it again')
} catch (e) {
  ok(false, `stopped: ${e.message}`, e.stack?.split('\n').slice(1, 3).join(' '))
} finally { await kit.stop() }
process.exit(done().fail ? 1 : 0)
