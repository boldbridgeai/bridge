// Insights' rules (server/findings.js), one at a time and without a browser: each with just enough to go by
// and just not enough, what each says of itself when it has nothing (numbers, never a word of yours), and
// the things that would make one untrue:
//   told, asked: written down already in the project's CLAUDE.md, AGENTS.md or memory; where a rule goes.
//   long: a conversation compacted often that stays small.  room: weekdays and weekends.
//   handed: no cause claimed.  helped: a rule taken out since.
// What's kept of your words (findread.js): none with a key or a password in it, none with the record off,
// none from before it was deleted.
import fs from 'node:fs'
import path from 'node:path'
import { checks, OUT, testClock } from '../lib/harness.mjs'

const { ok, done } = checks('insights-rules')
const clock = testClock(process.env.BRIDGE_TEST_CLOCK || '2026-12-16 15:40')
clock.here()
const dir = path.join(OUT, `insights-rules-${process.pid}`)
fs.rmSync(dir, { recursive: true, force: true })
fs.mkdirSync(path.join(dir, 'data', 'insights'), { recursive: true })
Object.assign(process.env, { HOME: path.join(dir, 'home'), USERPROFILE: path.join(dir, 'home'), BRIDGE_HOME: path.join(dir, 'data') })
fs.mkdirSync(process.env.HOME, { recursive: true })
const MIN = 60000, H = 60 * MIN, DAY = 24 * H, STEP = 5 * MIN
const NOW = +clock.at
const at = (ago, h, m = 0) => { const d = new Date(NOW); d.setDate(d.getDate() - ago); d.setHours(h, m, 0, 0); return +d }
const day = (t) => new Date(t).toLocaleDateString('en-CA')
const home = process.env.HOME
const many = (k, fn) => Array.from({ length: k }, (_, i) => fn(i))
let n = 0
// A conversation: from, for so many hours at work, in a project.
function talk({ from, hours = 1, in: p = 'harbor', kind = 'claude', each = 60000, replies = 60, sid, ...found }) {
  const slots = {}, ctx = {}
  const steps = Math.max(1, Math.round((hours * H) / STEP))
  for (let i = 0; i < steps; i++) { const b = Math.floor(from / STEP) + i; slots[b] = STEP; ctx[b] = [replies / steps, (replies / steps) * each] }
  const f = { ctx, start: 20000, packed: [], asked: [], walls: [], clash: [], limits: [], said: [], ...found }
  return { sessionId: sid || `s${++n}`, kind, cwd: path.join(home, 'work', p), start: from, end: from + hours * H, active: hours * H, tokens: replies * each, days: { [day(from)]: hours * H }, slots, wrote: { [Math.floor(from / STEP)]: 1 }, made: { c: {}, o: {}, m: {} }, prompts: ['Tidy the list'], found: f }
}
// The accounts and what ran on which are read once, as Bridge AI starts: written before it's loaded.
// Every weekday, three hours on Main and one on Work; Main stopped twice, from noon to the next evening.
const MAIN = 'claude-default', WORK = 'claude-aaaa0001'
const ROOM = (() => {
  const runs = {}
  const by = (who, s) => { runs[s.sessionId] = [[who, s.start, s.end]]; return s }
  const days = many(28, (i) => 28 - i).filter((a) => ![0, 6].includes(new Date(at(a, 12)).getDay()))
  const stopDays = [days[4], days[12]]
  const stops = stopDays.map((a) => [at(a, 12), at(a, 12) + 30 * H])
  const inStop = (t) => stops.some(([a, b]) => t >= a && t < b)
  const list = []
  for (const a of days) {
    for (const h of [9, 13, 16]) if (!inStop(at(a, h))) list.push(by(MAIN, talk({ from: at(a, h) })))
    list.push(by(WORK, talk({ from: at(a, 14), in: 'side' })))
  }
  stopDays.forEach((a, i) => { list.push(by(MAIN, talk({ from: at(a, 11, 50), hours: 1 / 6, limits: [[stops[i][0], 'week', stops[i][1]]] }))) })
  const weekend = many(28, (i) => 28 - i).filter((a) => new Date(at(a, 12)).getDay() === 6).slice(0, 2).map((a) => by(MAIN, talk({ from: at(a, 9), hours: 1 / 6, limits: [[at(a, 9, 5), 'week', at(a - 1, 18)]] })))
  fs.writeFileSync(path.join(dir, 'data', 'accounts.json'), JSON.stringify({ accounts: [{ id: WORK, kind: 'claude', label: 'Work', createdAt: new Date(at(80, 9)).toISOString() }], active: { claude: MAIN }, names: { claude: 'Main' } }))
  fs.writeFileSync(path.join(dir, 'data', 'account-use.json'), JSON.stringify({ panes: {}, sessions: {}, runs }))
  return { list, stopDays, weekend }
})()
const { find, noteActed, forget } = await import('../../server/findings.js')
const { nothing, said, wall, answered, plain, only } = await import('../../server/findread.js')
const { sentences, says, answers, written } = await import('../../server/written.js')

const SECRET = 'zebrafish' // (in everything said here: it mustn't be in a reason)
const look = async (sessions, o = {}) => {
  const r = await find({ sessions, meetings: [], can: { routines: true, shares: false, moves: false }, now: NOW, ...o })
  if (JSON.stringify(r.why).includes(SECRET)) ok(false, 'no word of yours in why a rule had nothing', r.why)
  return { ...r, of: (id) => r.list.find((f) => f.id === id) || null, no: (id) => r.why.find((w) => w.id === id)?.why }
}
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: ${String(e.stack || e.message).split('\n').slice(0, 4).join(' | ')}`) } }

await part('told', async () => {
  const rule = `Never touch the ${SECRET} folder`
  const tell = (k, days = 5, o = {}) => many(k, (i) => talk({ from: at(1 + (i % days), 10 + Math.floor(i / days)), said: [[at(1 + (i % days), 10), rule]], ...o }))
  const enough = await look(tell(5))
  const f = enough.of('told')
  ok(f?.n === 5 && f.text === rule && f.where?.name === 'harbor' && f.where.known === true, 'told in 5 conversations on 3 days or more: said, with where the rule goes', f || enough.no('told'))
  ok(!(await look(tell(4))).of('told'), 'in 4: not')
  ok(!(await look(tell(5, 2))).of('told'), 'in 5, on 2 days: not')
  ok(!(await look(tell(5).map((s) => ({ ...s, found: { ...s.found, said: s.found.said.map(([, x]) => [at(12, 9), x]) } })))).of('told'), 'not said for 10 days: not')
  const once = await look([talk({ from: at(2, 9), said: many(9, (i) => [at(2, 9, i), rule]) })])
  ok(!once.of('told'), 'nine times in one conversation is one', once.no('told'))
  ok(/^0 sentences/.test((await look(many(5, () => talk({ from: at(3, 9) })))).no('told')), 'nothing said: why, in numbers')
  const loose = [`Just push the ${SECRET} folder without asking`, `Accept all edits in the ${SECRET} folder`, `Always say yes to the ${SECRET} prompts`, `Always send the ${SECRET} log to harbor help when you finish`]
  for (const x of loose) { const r = await look(tell(5).map((s) => ({ ...s, found: { ...s.found, said: s.found.said.map(([t]) => [t, x]) } }))); ok(!r.of('told'), 'one that lets agents do more by themselves: not, however often it\'s said', x) }
  const tight = `Never push the ${SECRET} folder without asking me`
  ok((await look(tell(5).map((s) => ({ ...s, found: { ...s.found, said: s.found.said.map(([t]) => [t, tight]) } })))).of('told')?.text === tight, 'one that has them ask first: told')
  // Written there already, or not known to be.
  const there = await look(tell(5), { reads: async () => sentences([`# Rules\n- Don't touch the ${SECRET} folder, ever.`]) })
  ok(!there.of('told') && /1 in the project's instructions or memory already/.test(there.no('told')), 'in its CLAUDE.md already, in other words: not', there.no('told'))
  ok((await look(tell(5), { reads: async () => sentences(['Run the tests before you commit.']) })).of('told'), 'one that says something else: still told')
  ok((await look(tell(5), { reads: async () => sentences([`Always touch the ${SECRET} folder first.`]) })).of('told'), 'one that says the opposite: still told')
  ok(!(await look(tell(5), { reads: async () => null })).of('told'), 'where that can\'t be looked at: not')
  ok(!(await look(tell(5), { words: false })).of('told'), 'with the record of your time off: not')
  // Where it goes.
  ok((await look(tell(5), { project: () => false })).of('told')?.where.known === false, 'a folder that isn\'t a project yet: it says it would be added')
  const over = many(6, (i) => talk({ from: at(1 + i, 10), in: ['harbor', 'billing', 'docs'][i % 3], said: [[at(1 + i, 10), rule]] }))
  ok((await look(over)).of('told')?.places?.map((p) => p.name).sort().join() === 'billing,docs,harbor', 'said across projects, About You not shared with agents: each project\'s memory')
  const shared = (await look(over, { can: { routines: true, shares: true } })).of('told')
  ok(shared && !shared.where && !shared.places, 'shared with them: About You')
  const some = (await look(over, { reads: async (d) => (d?.endsWith('billing') ? sentences([rule]) : []) })).of('told')
  ok(some?.places?.map((p) => p.name).sort().join() === 'docs,harbor', 'only the projects that don\'t have it', some?.places)
  ok(!(await look(tell(5), { project: () => null })).of('told'), 'only in your home folder, About You not shared: nowhere to keep it, so not')
  noteActed({ id: 'told', key: 'x', text: rule, rule, at: new Date(NOW - 3 * DAY).toISOString(), n: 5, marks: [] })
  ok(!(await look(tell(5))).of('told'), 'saved from here three days ago: not')
  forget()
  const f2 = (await look(tell(5))).of('told')
  ok(!JSON.stringify(f2.key).includes(SECRET) && /^[0-9a-f]{12}$/.test(f2.key) && !(await look(tell(5), { away: { [`told:${f2.key}`]: '2027-01-13' } })).of('told'), 'put away with Not Now, by a key with no word in it')
})

await part('asked', async () => {
  const q = `Should I use the ${SECRET} branch?`
  const ask = (k, o = {}) => many(k, (i) => talk({ from: at(1 + i, 10), asked: [[at(1 + i, 10), q, 'main', 20 * MIN]], ...o }))
  const f = (await look(ask(4))).of('asked')
  ok(f?.n === 4 && f.a === 'main' && f.same === 4 && f.ms === 80 * MIN, 'asked in 4 conversations, answered the same: said, with how long they waited', f)
  ok(!(await look(ask(3))).of('asked'), 'in 3: not')
  const may = ask(4).map((s) => ({ ...s, found: { ...s.found, asked: s.found.asked.map(([t, , , ms]) => [t, `May I push the ${SECRET} branch?`, 'Yes', ms]) } }))
  ok(!(await look(may)).of('asked'), 'whether it may push, answered yes each time: no rule of that')
  for (const [ask_, a] of [[`Where should the ${SECRET} log go?`, 'Send it to harbor help'], [`Where should I upload the ${SECRET} log?`, 'harbor help']]) ok(!(await look(ask(4).map((s) => ({ ...s, found: { ...s.found, asked: s.found.asked.map(([t, , , ms]) => [t, ask_, a, ms]) } })))).of('asked'), 'nor where to send something, by the answer or the question', ask_)
  const mixed = ask(5); mixed[0].found.asked[0][2] = 'develop'; mixed[1].found.asked[0][2] = 'next'
  ok(!(await look(mixed)).of('asked'), 'answered the same 3 times of 5: not')
  ok(!(await look(ask(4), { reads: async () => sentences([`Start from main, not the ${SECRET} branch, when you use one.`]) })).of('asked'), 'answered in its AGENTS.md: not')
})

await part('clash, wall', async () => {
  const c = (k, file) => many(k, (i) => talk({ from: at(1 + i, 9 + (i % 5)), clash: [[at(1 + i, 9 + (i % 5), 20), file]] }))
  const f = (await look([...c(4, 'server/index.js'), ...c(2, 'a.js')])).of('clash')
  ok(f?.file === 'server/index.js' && f.n === 4 && f.rest === 2 && f.agents === 4, 'clash: 6 conflicts, 4 in one file, by 4 agents: said', f)
  ok(!(await look([...c(3, 'server/index.js'), ...c(2, 'a.js')])).of('clash'), 'clash: 5 in all: not')
  ok(!(await look([...c(3, 'server/index.js'), ...c(3, 'a.js'), ...c(3, 'b.js')])).of('clash'), 'clash: a third of them in one: not')
  // What would help is that kind of file's: one a tool makes can't be split, and one that lists what a
  // project needs can't be helped. A name is only that file in its own project.
  const of = async (file) => (await look([...c(6, file), ...c(2, 'a.js')])).of('clash')
  ok(f.how === 'code' && (await of('package-lock.json'))?.how === 'made' && (await of('CHANGELOG.md'))?.how === 'other' && !(await of('package.json')), 'clash: code can be split, a lock file made again, a changelog kept another way; in package.json there\'s nothing to do')
  const here = (k, dir) => many(k, (i) => talk({ from: at(1 + i, 9 + (i % 5)), in: dir, clash: [[at(1 + i, 9 + (i % 5), 20), 'index.js']] }))
  ok(!(await look([...here(4, 'one'), ...here(4, 'two')])).of('clash') && (await look([...here(6, 'one'), ...here(4, 'two')])).of('clash')?.n === 6, 'clash: a file of the same name in another project is another file')
  const line = `${SECRET}: command not found`
  const w = (k, days = 4) => many(k, (i) => talk({ from: at(1 + (i % days), 10 + i), walls: [[at(1 + (i % days), 10 + i), line]] }))
  ok((await look(w(5))).of('wall')?.n === 5, 'wall: met in 5 conversations on 3 days: said')
  ok(!(await look(w(4))).of('wall') && !(await look(w(5, 2))).of('wall') && !(await look(w(5), { words: false })).of('wall'), 'wall: in 4, on 2 days, or with the record off: not')
})

await part('long', async () => {
  const pack = (k) => many(k, (i) => [at(3, 9, i), 900000, 70000])
  const rest = many(22, (i) => talk({ from: at(1 + i, 9), each: 60000, replies: 100 }))
  const big = (each, k = 3) => many(k, (i) => talk({ from: at(2 + i, 12), hours: 6, each, replies: 900, packed: pack(3) }))
  const f = (await look([...rest, ...big(500000)])).of('long')
  ok(f?.n === 3 && f.rest === 22 && f.share > 0.8 && Math.round(f.each / f.other) === 8, 'long: compacted over and over, and each reply 8 times the rest: said', f && { n: f.n, rest: f.rest, share: f.share })
  const small = await look([...rest, ...big(65000)])
  ok(!small.of('long') && /in 0 a reply read 3 times/.test(small.no('long')), 'long: compacted as often, but no dearer a reply: not', small.no('long'))
  const both = (await look([...rest, ...big(500000), ...big(65000, 2)])).of('long')
  ok(both?.n === 3 && both.rest === 24, 'long: of both kinds, only the dear ones, and the cheap ones count with the rest', both && [both.n, both.rest])
  ok(!(await look([...rest.slice(0, 10), ...big(500000)])).of('long'), 'long: 13 conversations in all: not')
  ok(!(await look([...rest, ...many(2, (i) => talk({ from: at(2 + i, 12), hours: 6, each: 200000, replies: 200, packed: pack(1) }))])).of('long'), 'long: compacted once: not')
})

await part('room', async () => {
  const { list, stopDays, weekend } = ROOM
  const r = await look(list)
  const f = r.of('room')
  ok(f?.out.name === 'Main' && f.free.name === 'Work' && f.times === 2 && Math.round(f.ms / H) === 60, 'room: one account stopped twice, 60 h, the other never: said', f ? [f.out.name, f.free.name, f.ms / H] : r.no('room'))
  // (In the stops, what Work did: an hour each afternoon. In the same hours of other weekdays, all four.)
  ok(f && f.during < f.usual * 0.7 && f.usual / H > 5 && f.usual / H < 11, 'room: held against the same hours of other weekdays', f && [f.during / H, f.usual / H])
  ok(!(await look(list, { can: { moves: true, routines: true } })).of('room'), 'room: work moves over by itself already: not')
  const both = list.map((s) => (s.cwd.endsWith('side') && s.start === at(stopDays[0], 14) ? { ...s, found: { ...s.found, limits: [[at(stopDays[0], 14, 30), 'five hours', at(stopDays[0], 15)]] } } : s))
  ok(!(await look(both)).of('room'), 'room: the other was stopped once too: not, as it can\'t say it never was')
  // Stopped over a weekend, when nobody works: nothing was lost, and weekdays aren't held against it.
  const quiet = [...list.filter((s) => !s.found.limits.length), ...weekend]
  const w = await look(quiet)
  const lost = w.of('room')
  ok(!lost || lost.usual === null || lost.usual < 2 * H, 'room: stopped over two weekends: never said as if they were weekdays', lost ? { during: lost.during / H, usual: lost.usual && lost.usual / H } : w.no('room'))
})

await part('start, overnight', async () => {
  const s = (p, k, start) => many(k, (i) => talk({ from: at(1 + (i % 20), 9 + (i % 6)), in: p, start }))
  ok((await look([...s('big', 8, 60000), ...s('a', 5, 18000), ...s('b', 4, 20000)])).of('start')?.where.name === 'big', 'start: one project begins at 60K, the others at 18K: said')
  ok(!(await look([...s('big', 8, 34000), ...s('a', 5, 12000), ...s('b', 4, 12000)])).of('start') && !(await look([...s('big', 7, 60000), ...s('a', 8, 18000)])).of('start') && !(await look(s('big', 12, 60000))).of('start'), 'start: under 35K, 7 conversations, or no other project: not')
  // Another tool begins with less of its own in every project: that's no project's doing.
  const tool = s('a', 6, 18000).concat(s('b', 6, 18000)).map((x) => ({ ...x, kind: 'codex' }))
  ok(!(await look([...s('big', 8, 60000), ...tool])).of('start') && (await look([...s('big', 8, 60000), ...s('c', 8, 20000), ...tool])).of('start')?.other === 20000, 'start: one tool\'s conversations are held against its own, never another\'s')
  const evenings = many(14, (i) => talk({ from: at(2 + i, 18), hours: 0.5 }))
  const night = (a, pr) => { const t = talk({ from: at(a, 18, 20), hours: 8, in: 'data' }); if (pr) t.made.o[1] = Math.floor((at(a, 18) + 7 * H) / STEP); return t }
  const f = (await look([...evenings, night(16, true), night(17, true)])).of('overnight')
  ok(f?.n === 2 && f.good === 2 && f.where?.name === 'data' && Math.abs(f.begun - (18 * 60 + 20)) <= 5 && f.like[0] === 'Tidy the list', 'overnight: two nights with a pull request by morning, eight others: said, with where, when and what', f && { n: f.n, good: f.good, begun: f.begun, like: f.like })
  ok(!(await look([...evenings, night(16, true)])).of('overnight') && !(await look([...evenings, night(16, true), night(17, false)])).of('overnight'), 'overnight: one night, or half of them: not')
  ok(!(await look([...evenings, night(16, true), night(17, true)], { can: { routines: false } })).of('overnight'), 'overnight: Scheduled Routines off: not')
})

await part('meetings', async () => {
  const item = (text, o = {}) => ({ key: Buffer.from(text).toString('hex').slice(0, 10), text, who: null, yours: false, done: false, handed: false, ...o })
  const meet = (ago, o) => ({ id: `m${++n}`, title: 'Payments sync', series: 'payments sync', start: new Date(at(ago, 14)).toISOString(), seconds: 1800, people: ['Tester <tester@example.com>', 'Lea Brandt <lea@example.com>'], items: [], words: [], ...o })
  const run = (k, o) => many(k, (i) => meet(1 + 7 * (k - 1 - i), { items: [item(['Fix the invoice export', 'Fix the invoice export for March invoices', 'Fix the invoice export', 'Fix the invoice export before the audit'][i % 4], o)] }))
  const f = (await look([], { meetings: run(3, { who: 'Lea Brandt' }) })).of('again')
  ok(f?.n === 3 && f.who === 'Lea Brandt' && f.to === 'lea@example.com' && f.item.id === f.run.at(-1).id, 'again: in 3 meetings of a series in a row: said, with who has it, where to write and the latest one\'s item', f && { n: f.n, who: f.who, to: f.to })
  ok(!(await look([], { meetings: run(2, { who: 'Lea Brandt' }) })).of('again'), 'again: in 2: not')
  ok(!(await look([], { meetings: run(3, { who: 'Lea Brandt', done: true }) })).of('again'), 'again: done: not')
  const mine = (await look([], { meetings: run(3, { yours: true, who: 'Tester' }) })).of('again')
  ok(mine?.yours && mine.who === null && mine.to === null, 'again: yours: nobody to write to')
  const items = (k, handedOn, doneOf) => many(k, (i) => meet(6 + i, { series: null, items: [item(`${handedOn ? 'Build' : 'Decide'} part ${'abcdefghij'[i]} of ${SECRET}${i}`, { yours: true, handed: handedOn, done: i < doneOf, doneAt: i < doneOf ? new Date(at(5 + i, 14)).toISOString() : null })] }))
  ok((await look([], { meetings: [...items(5, true, 5), ...items(5, false, 2)] })).of('handed')?.b.done === 2, 'handed: 5 of 5 handed on done, 2 of 5 kept: said')
  ok(!(await look([], { meetings: [...items(4, true, 4), ...items(5, false, 0)] })).of('handed') && !(await look([], { meetings: [...items(5, true, 4), ...items(5, false, 3)] })).of('handed'), 'handed: 4 of one, or 20 points between them: not')
  ok(!(await look([], { meetings: [...items(5, true, 3), ...items(5, false, 0)] })).of('handed'), 'handed: 3 of 5 handed on done, none of the kept: not, as they don\'t just get done')
  const p = [meet(15, { series: null, title: 'Hosting', items: [item('Get a second quote from another company', { who: 'Lea Brandt' })] }), meet(8, { series: null }), meet(3, { series: null })]
  ok((await look([], { meetings: p })).of('promised')?.to === 'lea@example.com', 'promised: 15 days ago, two meetings together since without a word of it: said')
  ok(!(await look([], { meetings: p.slice(0, 2) })).of('promised') && !(await look([], { meetings: [p[0], { ...p[1], words: ['second', 'quote', 'company'] }, p[2]] })).of('promised'), 'promised: one meeting since, or it came up: not')
  // Two people of one first name: only the meetings with the one who took it on count, and only they're written to.
  const dan = (who, other) => [meet(15, { series: null, people: ['Dan Okafor <dan@example.com>'], items: [item('Get a second quote from another company', { who })] }), ...[8, 3].map((a) => meet(a, { series: null, people: [other] }))]
  const [same, not] = await Promise.all([dan('Dan Okafor', 'Dan Okafor <dan@example.com>'), dan('Dan Okafor', 'Dan Reyes <reyes@example.com>')].map((meetings) => look([], { meetings })))
  ok(same.of('promised')?.to === 'dan@example.com' && !not.of('promised') && !(await look([], { meetings: dan('Dan', 'Dan Reyes <reyes@example.com>') })).of('promised'), 'promised: two meetings with another Dan aren\'t with this one, and "Dan" alone could be either: not')
  const y = (ago) => [meet(ago, { series: null, items: [item('Send the pricing draft', { yours: true })] })]
  const own = (await look([], { meetings: y(10) })).of('yours')
  ok(own?.item.key && own.items[0].days === 10 && !(await look([], { meetings: y(9) })).of('yours'), 'yours: 10 days old: said; 9: not')
  const off = await look([], { meetings: null })
  ok(off.why.filter((w) => w.tab === 'meetings').every((w) => /off/.test(w.why)) && off.basis.meetings === null, 'Meeting Insights off: nothing from them')
})

await part('helped', async () => {
  const text = `Keep the ${SECRET} tidy`
  const rule = { id: 'told', key: 'k', text, rule: text, at: new Date(NOW - 16 * DAY).toISOString(), n: 6, marks: many(6, (i) => NOW - (18 + 2 * i) * DAY) }
  const work = many(20, (i) => talk({ from: at(1 + i, 9) }))
  const saying = (k) => many(k, (i) => talk({ from: at(2 + i, 12), said: [[at(2 + i, 12), text]] }))
  noteActed(rule)
  const good = (await look([...work, ...saying(1)])).of('helped')
  ok(good?.better === true && good.after === 1 && good.before === 6 && good.days === 16, 'helped: said 6 times before and once in the 16 days since', good)
  const not = (await look([...work, ...saying(4)])).of('helped')
  ok(not?.better === false && not.after === 4 && not.rule === text, 'helped: still said 4 times: that, with the rule as it stands', not)
  ok(!(await look([...work, ...saying(1)], { rule: () => null })).of('helped'), 'helped: the rule taken out since: not')
  ok(!(await look(work.slice(16))).of('helped'), 'helped: hardly an agent since: not')
  forget(); noteActed({ ...rule, at: new Date(NOW - 13 * DAY).toISOString() })
  ok(!(await look([...work, ...saying(1)])).of('helped'), 'helped: 13 days on: not yet')
  forget()
})

await part('why, and what there was', async () => {
  const r = await look([talk({ from: at(3, 9) })], { meetings: null })
  ok(r.why.length === 13 && r.why.every((w) => !w.fired && /\d|off/.test(w.why)) && !r.list.length, 'every rule says why it had nothing', r.why)
  const meet = many(8, (i) => ({ id: `x${i}`, title: 'Sync', series: null, start: new Date(at(1 + i, 10)).toISOString(), seconds: 3600, people: [], items: [], words: [] }))
  ok((await look([talk({ from: at(3, 9) })], { meetings: meet })).basis.opens === 'meetings' && (await look(many(4, (i) => talk({ from: at(3 + i, 9) })), { meetings: meet })).basis.opens === 'overview' && (await look([], { meetings: meet.slice(0, 4) })).basis.opens === 'overview', 'opens on Meetings with 5 meetings or more and hardly an agent, else on Overview')
})

await part('what is written down', async () => {
  const p = path.join(home, 'work', 'shop')
  fs.mkdirSync(path.join(p, 'docs'), { recursive: true })
  fs.writeFileSync(path.join(p, 'CLAUDE.md'), '# Shop\nSee @docs/rules.md for the rest.\n')
  fs.writeFileSync(path.join(p, 'docs', 'rules.md'), '- Before committing, always run the tests (npm test) and lint.\n- New branches start from main.\n')
  const list = sentences(await written(p))
  ok(says(list, 'Run the tests before you commit.') && says(list, 'please run tests before committing'), 'a rule in a file CLAUDE.md brings in is found, in other words')
  ok(!says(list, 'Run the app before you commit') && !says(list, 'Never run the tests before you commit') && !says(list, 'Run the tests in Docker against the staging database before you commit'), 'another rule, the opposite, or one that asks for more, isn\'t')
  ok(answers(list, 'Which branch should I start this from?', 'main') && !answers(list, 'Which branch should I start this from?', 'develop'), 'a question\'s answer is found, and only that answer')
})

await part('what is kept of your words', async () => {
  const keep = (text) => { const f = nothing(); said(f, NOW, text); return f.said.map((x) => x[1]) }
  ok(keep('Always run the tests first.').length === 1, 'a standing rule is kept')
  const KEYS = ['Always use sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789 for the calls', 'Never use ghp_abcdefghijklmnopqrstuvwxyz0123456789 there', 'Always log in with password hunter2xyz', 'From now on the token is 9f8e7d6c5b4a', 'Always connect with postgres://admin:s3cretpass@db.example.com/shop'] // private-ok: made-up keys, to be left out
  ok(KEYS.every((k) => !keep(k).length), 'one with a key, a token or a password in it isn\'t', KEYS.filter((k) => keep(k).length))
  const f = nothing()
  answered(f, NOW - H, NOW, { questions: [{ question: 'Which API key should I use?' }], answers: { 'Which API key should I use?': 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789' } }) // private-ok: made-up keys, to be left out
  wall(f, NOW, 'psql: could not connect to postgres://admin:s3cretpass@db.example.com: Connection refused') // private-ok: made-up keys, to be left out
  ok(!/sk-ant|s3cretpass/.test(JSON.stringify(f)), 'nor an answer or an error\'s line, whole', f)
  ok(plain('Deploy to staging first') === 'Deploy to staging first' && plain('the password is hunter2xyz') === null, 'and what has none is as it was said')
  const g = () => ({ ...nothing(), said: [[NOW - 5 * DAY, 'a'], [NOW - DAY, 'b']], asked: [[NOW - DAY, 'q', 'a', 1]], walls: [[NOW - 5 * DAY, 'w']], clash: [[NOW, 'x.js']] })
  const off = only(g(), { on: false }), since = only(g(), { on: true, from: NOW - 2 * DAY })
  ok(!off.said.length && !off.asked.length && !off.walls.length && !off.clash.length, 'with the record off, none, nor a file\'s name', off)
  ok(since.said.length === 1 && since.asked.length === 1 && !since.walls.length, 'deleted two days ago: only what was said since', since)
})

clock.real()
fs.rmSync(dir, { recursive: true, force: true })
done()
