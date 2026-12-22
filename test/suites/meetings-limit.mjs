// A meeting's model at its usage limit: Claude Code (cli:claude) writing the notes and AI Assist,
// with your usual login at its weekly limit. Claude Code then answers "You've hit your weekly
// limit · resets 4am" instead, which used to pass for its answer: Assist showed nothing, saying
// nothing, and the limit's message was saved as the meeting's notes. Checked:
//   Assist with no account left says why (the limit), never nothing;
//   with another Claude Code account that has room (Personal), Assist and the notes carry on there;
//   every account out: said so, all of them;
//   notes saved before as only the limit's message are set aside and written again at the next start;
//   when it's tried again: when the limit resets, as its message says, kept across a restart, and only
//   on the models picked for Meeting notes; with no time said, at growing gaps for at least a day.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, sleep, TEST } from '../lib/harness.mjs'
import { resetAt } from '../../shared/limitreset.js'

const { ok, done } = checks('meetings-limit')

// ---------- When a limit resets, from its words ----------
{
  const now = Date.parse('2026-12-22T20:00:00Z')
  const says = [
    ["You've hit your weekly limit · resets 4am (America/Los_Angeles)", '2026-12-23T12:00'], ['resets Jan 2, 5pm (Europe/Paris)', '2027-01-02T16:00'],
    ['Resets Dec 30 at 5:30am (America/Los_Angeles)', '2026-12-30T13:30'], ["You've hit your usage limit. Try again in 2 hours 5 minutes.", '2026-12-22T22:05'],
    ['Rate limited. Please try again in 6m0s.', '2026-12-22T20:06'], ['Claude AI usage limit reached|1798000000', '2026-12-23T04:26'],
    ["You've hit your usage limit.", null], ['Try again later', null], ['resets 4am (Nowhere/Here)', null], ['resets 11:55am (America/Los_Angeles)', null], ['Please try again in 500ms', null],
  ]
  const wrong = says.map(([s, want]) => [s, resetAt(s, now), want]).filter(([, got, want]) => (got ? new Date(got).toISOString().slice(0, 16) : null) !== want)
  ok(!wrong.length, 'the time a limit resets, read from its message in its time zone; none guessed when it says none', wrong)
}
const kit = await startKit('meetings-limit')
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
const dirOf = (id) => path.join(kit.data, 'meetings', id)
const said = (id, rows) => fs.appendFileSync(path.join(dirOf(id), 'transcript.jsonl'), rows.map(([src, t0, text]) => JSON.stringify({ src, t0, t1: t0 + 3, text, engine: 'test' })).join('\n') + '\n')
const runs = () => { try { return fs.readFileSync(path.join(kit.home, 'claude-print.log'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }
const err = (p, body, method) => kit.api(p, body, method).then(() => null, (e) => e.message)
const usual = path.join(kit.home, '.claude')
const out = (dir, on) => { fs.mkdirSync(dir, { recursive: true }); const f = path.join(dir, 'stand-in-limit'); if (on) fs.writeFileSync(f, ''); else fs.rmSync(f, { force: true }) }
const LINES = [['them', 2, 'I led the move to electric vans at Northwind Traders and cut fuel costs by a third, with new routes and a charging plan for every depot.'], ['you', 9, 'How did you measure those savings, and did they hold up through the winter when the vans had less range?']]

try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/agents/catalog')
  await kit.api('/settings', { meetings: { autoSummary: false, cleanup: false, nameSpeakers: false, folder: path.join(kit.home, 'Meeting notes') }, jobModels: { notes: ['cli:claude'] } }, 'PATCH')
  out(usual, true)
  // Signed in to Claude Code, so it's one of the models reached: the notes on it, picked for them in
  // Models for Each Task, and live AI Assist on its own row, Automatic, which is your sign-in first.
  fs.writeFileSync(path.join(usual, '.credentials.json'), '{}')
  await kit.api('/subscriptions?refresh=1')
  await kit.api('/chat/models?refresh=1')

  // Your usual login out, and no other account: Assist says why.
  const J = await kit.api('/meetings', { title: 'Interview - Mara Lind', call: false })
  await kit.api(`/meetings/${J.id}/assist`, { on: true })
  said(J.id, LINES)
  const why = await err(`/meetings/${J.id}/assist`, {})
  let J1 = await kit.api(`/meetings/${J.id}`)
  ok(/usage limit/.test(J1.assistError || '') && /weekly limit/.test(J1.assistError || '') && !J1.assistItems.length, 'Assist at the limit, with no other account: it says so, not nothing', { why, error: J1.assistError })
  ok(!!J1.assistAt, 'and when it last looked', J1.assistAt)

  // Another account with room: Assist carries on there.
  const personal = await kit.api('/accounts', { kind: 'claude', label: 'Personal' })
  const pid = personal.id || personal.account?.id
  ok(!!pid, 'a second Claude Code account, Personal', personal)
  const pdir = path.join(kit.data, 'accounts', pid)
  out(pdir, false)
  const before = runs().length
  await kit.api(`/meetings/${J.id}/assist`, {})
  J1 = await kit.api(`/meetings/${J.id}`)
  const tried = runs().slice(before)
  ok(J1.assistItems.length === 1 && /measured the savings/.test(J1.assistItems[0].text) && !J1.assistError, 'Personal has room: Assist suggests, and the error is gone', { items: J1.assistItems, error: J1.assistError })
  ok(tried.length === 2 && tried[0].limited && !tried[0].dir && !tried[1].limited && tried[1].dir === pdir, 'it tried your usual login, at its limit, then Personal', tried)

  // The notes, the same way: written on Personal, not the limit's message.
  await kit.api(`/meetings/${J.id}/stop`, {})
  await kit.api(`/meetings/${J.id}/summary`, {})
  const notes = await until(async () => { const m = await kit.api(`/meetings/${J.id}`); return m.summary || null }, 30000, 300)
  ok(/stand-in's notes/.test(notes || '') && !/weekly limit/.test(notes || ''), 'the notes are written on Personal, not "You\'ve hit your weekly limit"', notes)

  // Every account out: said, all of them.
  out(pdir, true)
  const K = await kit.api('/meetings', { title: 'Interview - Theo Park', call: false })
  await kit.api(`/meetings/${K.id}/assist`, { on: true })
  said(K.id, LINES)
  await err(`/meetings/${K.id}/assist`, {})
  const K1 = await kit.api(`/meetings/${K.id}`)
  ok(/all 2 of your accounts/.test(K1.assistError || ''), 'every account out: Assist says so', K1.assistError)
  await kit.api(`/meetings/${K.id}/stop`, {})
  await kit.api(`/meetings/${K.id}/summary`, {})
  const failed = await until(async () => { const m = await kit.api(`/meetings/${K.id}`); return m.summaryError || null }, 30000, 300)
  const K2 = await kit.api(`/meetings/${K.id}`)
  ok(/usage limit/.test(failed || '') && !K2.summary, "and the notes aren't written, saying why, rather than saved as the limit's message", { failed, summary: K2.summary })

  // Tried again when it resets: 4am in Los Angeles, as the message says, not in a few seconds, on the
  // model picked for Meeting notes alone, and still so after Bridge AI starts again.
  const metaOf = () => JSON.parse(fs.readFileSync(path.join(dirOf(K.id), 'meeting.json'), 'utf8'))
  const four = (at) => /^0?4:0[0-5]/.test(new Date(at).toLocaleTimeString('en-US', { timeZone: 'America/Los_Angeles' }))
  const when = await until(() => metaOf().summaryRetryAt, 5000)
  ok(!!when && four(when) && Date.parse(when) - Date.now() < 864e5 + 6e4, 'tried again when the limit resets, as its message says', when)
  ok((metaOf().summaryTried || []).every((x) => x === 'cli:claude'), 'only on the model picked for Meeting notes', metaOf().summaryTried)
  let n0 = runs().length
  await kit.restart()
  await sleep(7000)
  ok(metaOf().summaryRetryAt === when && runs().length === n0, 'after a restart it still waits for then, and asks nothing before', { at: metaOf().summaryRetryAt, asked: runs().length - n0 })

  // A limit that doesn't say when: at growing gaps, well past six tries, for more than a day.
  {
    // (Read here with a data folder of the test's own.)
    process.env.BRIDGE_HOME = path.join(kit.home, 'unit')
    const { nextTry, troubleOf } = await import('../../server/meetings.js')
    const e = Object.assign(new Error("You've hit your usage limit."), { code: 'limit' })
    let now = Date.now(), tries = 0
    const since = now, gaps = []
    for (;;) { const at = nextTry(e, { tries: ++tries, since, now }); if (!at || tries > 200) break; gaps.push((at - now) / 6e4); now = at }
    ok(gaps[0] === 10 && gaps[1] === 20 && Math.max(...gaps) === 240 && gaps.every((g, i) => !i || g >= gaps[i - 1]) && now - since > 864e5 && tries < 60, 'a limit that says no time: ten minutes, then growing gaps up to four hours, for more than a day, and then no more', { gaps, hours: (now - since) / 36e5 })
    const soon = Object.assign(new Error('Rate limited. Please try again in 20s.'), { status: 429 })
    ok(nextTry(soon, { tries: 5, since: now, now }) - now >= 3600e3 && !nextTry(soon, { tries: 40, since: now - 4 * 864e5, now }), '"try again in 20s", said each time: at growing gaps too, and not for ever')
    const m = metaOf()
    ok(!troubleOf(m) && troubleOf({ ...m, summaryRetryAt: null })?.what === 'summary', 'Home has it among what needs you only once it is not tried again by itself', troubleOf({ ...m, summaryRetryAt: null }))
    const broken = Object.assign(new Error('The API key was turned down'), { status: 401 })
    ok(nextTry(broken, { tries: 6, since }) && !nextTry(broken, { tries: 7, since }), 'one that no wait fixes: six tries, as before')
  }

  // Notes saved before as only the limit's message: set aside, and written again once it starts.
  // (Saved while it's closed: open, it tries the failed notes again a few seconds on, and with
  // Personal back it wrote them over the limit's message first, now and then on CI's Windows.)
  await kit.restart(() => {
    out(pdir, false)
    fs.writeFileSync(path.join(dirOf(K.id), 'summary.md'), "You've hit your weekly limit · resets 4am (America/Los_Angeles)\n")
  })
  const again = await until(async () => { const m = await kit.api(`/meetings/${K.id}`); return /stand-in's notes/.test(m.summary || '') ? m.summary : null }, 40000, 500)
  ok(!!again && fs.existsSync(path.join(dirOf(K.id), 'summary-limit.md')), 'notes that were only the limit\'s message: set aside and written again at the next start', { again, files: fs.readdirSync(dirOf(K.id)) })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-2000))
} finally {
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
