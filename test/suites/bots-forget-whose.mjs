// Whose a command is, and whose the words are that !forget me deletes (server/frontdesk.js, botforget.js,
// botmemory.js, connhub.js namedAt), at the desk itself: in a folder of the test's own, with a stand-in
// channel, and no agent, no Slack and no browser.
//   A command only counts as somebody says it to the bot themselves: not in what a Chief asks it, in what
//   a bot hands on, in a scheduled post's words, in a test, nor as an app posts it in their name; nor does
//   "approve 1". Whoever waits hears why. By name, it's the bot whose name is written, and a command.
//   What it remembers is theirs by who said it, never by the words it shares with theirs. A note it made
//   for somebody else in an answer that had read them, or was given something from them, or with their
//   name, is set aside for you, and they never hear "Done" meanwhile; you keep it for that person alone,
//   and once you delete it, its other copies go too. What somebody else said as well stays, as theirs.
//   Your corrections of what it answered them wait in Recently Deleted, without what they had asked.
//   A command handed on to a bot that's answering somebody else leaves that answer alone.
//   What a scheduled post had read goes too; one from before that didn't say whose is said, never "Done".
//   Stopped just as it was over, before they were told: they're told as Bridge AI starts again.
import fs from 'node:fs'
import path from 'node:path'
import { checks, sleep, until, OUT } from '../lib/harness.mjs'

const { ok, done } = checks('bots-forget-whose')
const base = path.join(OUT, 'bots-forget-whose')
fs.rmSync(base, { recursive: true, force: true })
const D = path.join(base, 'data')
fs.mkdirSync(D, { recursive: true })
process.env.BRIDGE_HOME = D
process.env.HOME = process.env.USERPROFILE = path.join(base, 'home')
fs.mkdirSync(process.env.HOME, { recursive: true })
const { makeFrontDesk } = await import('../../server/frontdesk.js')
const { namedAt } = await import('../../server/connhub.js')
const store = await import('../../server/bots.js')
const { makeTrace } = await import('../../server/trace.js')
const { makeMemory } = await import('../../server/botmemory.js')
const trash = await import('../../server/trash.js')
const pointers = await import('../../server/pointers.js')
// (As index.js has it.)
const keepBotMemory = trash.records('botmemory', { out: ({ bot, item, copy }) => { if (!copy && d.memory.list(bot).some((x) => x.id === item.id)) d.memory.remove(bot, item.id) }, back: ({ bot, item, n }) => { d.memory.putBack(bot, item, n, { by: 'Tester' }); return { bot } }, view: (e) => ({ of: e.data.of }) })

const OWNER = { id: 'U0OWNER', name: 'Tester' }, DANA = { id: 'U0DANA', name: 'Dana' }, SAM = { id: 'U0SAM', name: 'Sam' }, EVE = { id: 'U0EVE', name: 'Eve' }, OMAR = { id: 'U0OMAR', name: 'Omar' }
const P = { id: 'C0LAUNCH', kind: 'channel', name: 'launch', private: false }
const posted = []
const helpers = new Map() // the agents "at work"
const delegate = new Proxy({ list: () => {}, get: (x) => helpers.get(x) || null, launched: async () => {}, scrub: () => [], drop: async () => {}, shut: () => {}, tabOf: (h) => h.title, sessionsOf: () => [], add: () => { throw new Error('no agent here') } }, { get: (t, k) => t[k] ?? (() => null) })
const channel = (id) => ({ id, state: () => ({ state: 'connected', team: { id: 'T1' } }), connected: () => true, start() {}, stop() {}, react: async () => {}, status: async () => {}, post: async (reply, text) => { posted.push({ bot: id, text }); return { ts: String(Date.now() / 1000) } }, whisper: async () => {}, context: async () => ({ kind: 'thread', messages: [], pins: [] }) })
const dirOf = (id) => path.join(store.DIR, id)
const traceOf = (id) => makeTrace(dirOf(id), () => ({ bot: id, owner: 'Tester' }))
const bot = (name, set = {}) => { const b = store.create({ name }, 'Tester'); store.save(b.id, { owner: OWNER, who: 'channels', ...set }); return b.id }
let n = 1000
// A question already in a bot's record.
const got = (t, id, q, who, text, more = {}) => t.append('received', { q: `${id}-q${q}`, conv: 'C0LAUNCH:1.0', channel: P.id, thread_ts: '1.0', ts: `${++n}.0`, person: who, place: P, how: 'mention', text, asked: new Date().toISOString(), reply: { channel: P.id, thread: '1.0' }, platform: 'slack', ...more })
const at = (id, q, conv = 'C0LAUNCH:1.0') => ({ q: `${id}-q${q}`, conv, channel: P.id, ts: '1.0' })
const events = (id) => traceOf(id).events()
const kept = (id) => { try { return JSON.parse(fs.readFileSync(path.join(dirOf(id), 'memory.json'), 'utf8')).items } catch { return [] } }
const filesWith = (word) => fs.readdirSync(D, { recursive: true }).filter((f) => { try { return fs.readFileSync(path.join(D, f), 'utf8').includes(word) } catch { return false } })
let d = null
let full = false // the disk, for what goes to Recently Deleted
const say = async (id, who, text, more = {}) => {
  const had = posted.length
  const ts = (Date.now() / 1000).toFixed(6)
  await d.hear(id, { ts, channel: P.id, thread: null, mention: true, dm: false, typed: true, from: who, text, place: P, at: new Date().toISOString(), late: false, reply: { channel: P.id, thread: ts }, platform: 'slack', ...more })
  await until(() => posted.length > had, 1500, 20)
  return posted.slice(had).map((x) => x.text).join('\n')
}
const part = async (title, fn) => { try { await fn() } catch (e) { ok(false, `${title}: ran to its end`, String(e.stack || e).slice(0, 900)) } }

try {
  // ---------- What each has, before the desk starts ----------
  const chief = bot('Chief', { auto: true }), mk = bot('Marketing', { auto: true, memory: 'auto' })
  got(traceOf(mk), mk, 1, SAM, 'When does the Cobblestone campaign start?')
  const note = makeMemory(dirOf(mk)).add({ kind: 'person', of: SAM.id, ofName: 'Sam', text: 'Sam runs the Cobblestone account', source: 'owner', keep: true, by: 'Tester' }).item
  const approve = got(traceOf(mk), mk, 2, { ...OWNER }, 'Change the plan')
  // [what Dana said, what Sam asked next in that thread, what the bot noted from its answer to Sam or you
  // corrected it to]. first: noted before Dana spoke; apart: in a thread of Sam's own; elsewhere: somebody
  // else has said it too, in another.
  const cases = {
    paraphrase: ['My wife is due in June, so I am off then', 'Who covers the summer?', { note: 'Dana is off: his wife is due in June, someone else has to cover' }],
    otherwise: ['My wife is due in June, so I am off then', 'Who covers the summer?', { note: 'New baby on the way: find cover' }],
    short: ['Ann got the sack', 'Is payroll right?', { note: 'Payroll: not Ann, she got the sack' }],
    elsewhere: ['I have surgery on the 9th', 'Who takes the release?', { note: 'Surgery that week, so ask Priya or Omar for the release' }, { elsewhere: 'Is surgery that week covered, and who takes the release?' }],
    files: ['Is the refund limit still 500 dollars without approval?', 'What is the policy?', { note: 'Refund limit: 500 dollars without approval' }],
    greek: ['είναι για το', 'Τι νέα;', { note: 'είναι για το γραφείο' }],
    script: ['启动代码是冬青', '现在怎么样？', { note: '代码是冬青' }],
    named: ['Morning all', 'Who takes the release?', { note: 'Priya takes the release: dana has left' }, { apart: true }],
    correction: ['Thanks, that was a quick answer', 'When does the shop open?', { edit: 'At 9, and at 10 on Sundays.' }],
    first: ['The Foxglove budget is final', 'Who signs refunds?', { note: 'Priya signs refunds for Foxglove' }, { first: true }],
    apart: ['The Foxglove budget is final', 'Who signs refunds?', { note: 'Priya signs refunds for Foxglove' }, { apart: true }],
    mine: ['The Foxglove budget is final', 'Who signs refunds?', { edit: 'Priya, but for the Foxglove ones.' }, { apart: true }],
  }
  // Noted from an answer.
  const noted = (id, t, q, who, text, conv = 'C0LAUNCH:1.0', source = 'remember') => {
    const { item } = makeMemory(dirOf(id)).add({ kind: 'bot', text, source, from: { q: `${id}-q${q}`, conv, person: who }, keep: true, by: 'kept straight away' })
    t.append('memory.proposed', { ...at(id, q, conv), item: { id: item.id, kind: 'bot', of: null, ofName: null, text, source, state: 'kept' }, by: 'Desk' })
    return item
  }
  // An answer to somebody, over, given what it remembered (memory: ids), and what it read kept (words).
  const answered = (id, t, q, conv, memory, words) => {
    t.append('run.started', { ...at(id, q, conv), helper: `h${q}`, agent: 'claude', memory, with: [], pane: `w1:p${q}`, term: 'builtin' })
    const file = t.keep('runs', `${id}-q${q}-h${q}.jsonl`, `${JSON.stringify({ role: 'user', text: words })}\n`)
    t.append('run.finished', { ...at(id, q, conv), helper: `h${q}`, end: 'finished', agent: 'claude', pane: `w1:p${q}`, term: 'builtin', transcript: { file, bytes: 80 } })
    t.append('sent', { ...at(id, q, conv), channel: P.id, kind: 'answer', text: 'Yes.' })
  }
  const ids = {}
  for (const [k, [dana, sam, what, o = {}]] of Object.entries(cases)) {
    const id = ids[k] = bot(`Desk ${k}`, { memory: 'auto', auto: false })
    const t = traceOf(id), conv = o.apart ? 'C0LAUNCH:2.0' : 'C0LAUNCH:1.0'
    if (o.elsewhere) got(t, id, 9, OMAR, o.elsewhere, { conv: 'C0LAUNCH:9.0' })
    if (!o.first) got(t, id, 1, DANA, dana)
    got(t, id, 2, SAM, sam, { conv })
    if (what.note) noted(id, t, 2, SAM, what.note, conv)
    t.append('draft', { ...at(id, 2, conv), text: 'I am not sure.', auto: false, sources: [] })
    if (o.first) got(t, id, 1, DANA, dana)
  }
  // Dana wrote a list of words first; three notes from answers to Sam there.
  const list = bot('Desk list', { memory: 'auto', auto: false })
  {
    const t = traceOf(list)
    got(t, list, 1, DANA, 'refund approval office holiday support release friday priya omar')
    got(t, list, 2, SAM, 'Who does what?')
    for (const x of ['Refund approval: Priya', 'Office holiday support: Omar', 'Release friday']) noted(list, t, 2, SAM, x)
  }
  // A busy bot: many notes from answers there, some given to answers since.
  const many = bot('Desk many', { memory: 'auto', auto: false })
  {
    const t = traceOf(many)
    got(t, many, 1, DANA, 'We picked Figwort for the northern move')
    got(t, many, 2, SAM, 'What is it called?')
    const made = Array.from({ length: 120 }, (_, i) => noted(many, t, 2, SAM, `Figwort fact ${i}`).id)
    for (let i = 0; i < 20; i++) { const c = `C0LAUNCH:7${i}.0`; got(t, many, 10 + i, OMAR, 'And now?', { conv: c }); answered(many, t, 10 + i, c, [made[i]], `Figwort fact ${i}`) }
  }
  // Something Dana taught it, given to an answer to Sam in another thread, which made a note of its own.
  const given = bot('Desk given', { memory: 'auto', auto: false })
  {
    const t = traceOf(given)
    got(t, given, 1, DANA, 'remember that the code name is Larkspur')
    const { id } = noted(given, t, 1, DANA, 'the code name is Larkspur', 'C0LAUNCH:1.0', 'asked')
    got(t, given, 2, SAM, 'What does the footer say?', { conv: 'C0LAUNCH:2.0' })
    answered(given, t, 2, 'C0LAUNCH:2.0', [id], 'The code name is Larkspur')
    noted(given, t, 2, SAM, 'The footer says Larkspur, the code name', 'C0LAUNCH:2.0')
  }
  // A note from an answer to Sam where Dana and Eve had spoken, given since to an answer to Omar.
  // An answer to Sam where Dana had spoken; then Sam elsewhere, given that one, and Omar, given nothing.
  const passed = bot('Desk passed', { memory: 'auto', auto: false })
  {
    const t = traceOf(passed)
    got(t, passed, 1, DANA, 'We picked Larkspur for the northern move')
    got(t, passed, 2, SAM, 'What do people call it?')
    for (const [q, who, text, earlier] of [[3, SAM, 'Boxes for Larkspur arrive on Monday', { turns: 0, person: 1, of: [`${passed}-q2`] }], [4, SAM, 'Vans for Larkspur come on Tuesday', { turns: 0, person: 1 }], [5, OMAR, 'Priya books the vans', null]]) {
      got(t, passed, q, who, 'What is next?', { conv: `C0LAUNCH:${q}.0` })
      t.append('run.started', { ...at(passed, q, `C0LAUNCH:${q}.0`), helper: `h${q}`, agent: 'claude', memory: [], with: [], pane: `w1:p${q}`, term: 'builtin', ...(earlier ? { earlier } : {}) })
      t.append('run.finished', { ...at(passed, q, `C0LAUNCH:${q}.0`), helper: `h${q}`, end: 'finished', agent: 'claude', pane: `w1:p${q}`, term: 'builtin' })
      noted(passed, t, q, who, text, `C0LAUNCH:${q}.0`)
    }
  }
  // What Sam calls three files, noted from an answer to Sam where Dana had spoken: in Dana's words, in
  // Sam's, and in nobody's.
  const names = bot('Desk names', { memory: 'auto', auto: false })
  {
    const t = traceOf(names)
    const files = path.join(process.env.HOME, 'files')
    fs.mkdirSync(files, { recursive: true })
    got(t, names, 1, DANA, 'It is in the Larkspur sheet')
    got(t, names, 2, SAM, 'Where is the price list?')
    const items = ['Larkspur sheet', 'price list', 'northern numbers'].map((words, i) => {
      const file = path.join(files, `${i}.md`)
      fs.writeFileSync(file, 'x')
      const now = new Date().toISOString()
      t.append('pointer.learned', { ...at(names, 2), words, pointer: `p${i + 1}`, path: file })
      return { id: `p${i + 1}`, words, to: { kind: 'file', ref: fs.realpathSync(file) }, note: null, by: { kind: 'bot', bot: names, name: 'Desk' }, yours: false, pinned: false, bots: false, person: SAM, place: { kind: 'dm', id: 'D1', private: true }, at: now, seenAt: now, seen: 1 }
    })
    fs.writeFileSync(path.join(D, 'pointers.json'), JSON.stringify({ next: 4, items }))
  }
  const both = bot('Desk both', { memory: 'auto', auto: false })
  {
    const t = traceOf(both)
    got(t, both, 1, DANA, 'We picked Larkspur for the northern move')
    got(t, both, 2, EVE, 'And Thistledown for the southern one')
    got(t, both, 3, SAM, 'What do people call the two moves?')
    const { id } = noted(both, t, 3, SAM, 'Two moves this year, called Larkspur and Thistledown')
    got(t, both, 4, OMAR, 'What is planned?', { conv: 'C0LAUNCH:4.0' })
    answered(both, t, 4, 'C0LAUNCH:4.0', [id], 'Two moves this year, called Larkspur and Thistledown')
  }
  const again = bot('Desk again', { memory: 'auto', auto: false })
  {
    const t = traceOf(again)
    got(t, again, 1, DANA, 'We picked Larkspur for the northern move')
    got(t, again, 3, SAM, 'What do people call it?')
    const { id } = noted(again, t, 3, SAM, 'One move this year is called Larkspur')
    got(t, again, 4, OMAR, 'What is planned?', { conv: 'C0LAUNCH:4.0' })
    answered(again, t, 4, 'C0LAUNCH:4.0', [id], 'One move this year is called Larkspur')
  }
  const binned = bot('Desk binned', { memory: 'auto', auto: false }), pruned = bot('Desk pruned', { memory: 'auto', retention: '90d', auto: false }), stuck = bot('Desk stuck', { memory: 'auto', auto: false })
  for (const id of [binned, pruned, stuck]) {
    const t = traceOf(id)
    got(t, id, 1, DANA, 'The Foxglove budget is final')
    got(t, id, 2, SAM, 'Who signs refunds?')
    noted(id, t, 2, SAM, 'Priya signs refunds for Foxglove and every customer')
  }
  {
    const dir = path.join(dirOf(pruned), 'trace')
    const month = fs.readdirSync(dir).find((x) => x.endsWith('.jsonl'))
    fs.renameSync(path.join(dir, month), path.join(dir, '2020-01.jsonl'))
  }
  const broken = bot('Desk broken', { memory: 'auto', auto: false })
  fs.writeFileSync(path.join(dirOf(broken), 'memory.broken-1700000000000.json'), '{"next":2,"items":[{"text":"Dana is off in Ju')
  const same = bot('Desk same', { memory: 'auto' }), mineToo = bot('Desk mine too', { memory: 'auto' }), thread = bot('Desk thread', { auto: true, replies: 'thread' })
  got(traceOf(thread), thread, 1, DANA, 'When is the Foxglove launch?')
  traceOf(thread).append('run.started', { ...at(thread, 1), helper: 'h1', agent: 'claude', memory: [], with: [], pane: 'w1:p1', term: 'builtin' })
  traceOf(thread).append('run.finished', { ...at(thread, 1), helper: 'h1', end: 'finished', agent: 'claude', pane: 'w1:p1', term: 'builtin' })
  traceOf(thread).append('sent', { ...at(thread, 1), channel: P.id, kind: 'answer', text: 'Soon.' })
  // One that's answering Sam.
  const busy = bot('Files', { auto: true })
  got(traceOf(busy), busy, 1, SAM, 'Tidy the price list please')
  traceOf(busy).append('run.started', { ...at(busy, 1), helper: 'busy1', agent: 'claude', memory: [], with: [], pane: 'w1:p1', term: 'builtin' })
  helpers.set('busy1', { id: 'busy1', state: 'working', paneId: 'w1:p1', term: 'builtin', startedAt: new Date().toISOString(), title: 'x' })
  const own = bot('Desk own', { memory: 'auto', auto: false }), noRoom = bot('Desk no room', { memory: 'auto', auto: false })
  for (const id of [own, noRoom]) {
    got(traceOf(id), id, 1, DANA, 'When does the Snapdragon shop open?')
    traceOf(id).append('draft', { ...at(id, 1), text: 'I am not sure.', auto: false, sources: [] })
  }
  // Two scheduled posts that had read the channel: one that says whose messages, one from before.
  const posts = {}
  for (const [k, people] of [['now', [DANA.id, SAM.id]], ['before', null], ['others', [SAM.id]]]) {
    const id = posts[k] = bot(`Posts ${k}`, { auto: false })
    const t = traceOf(id), conv = `C0LAUNCH:${k}`, x = at(id, 1, conv)
    got(t, id, 1, { ...OWNER, you: true }, 'Sum up today in this channel', { conv, how: 'scheduled', routine: { id: 'r1', name: 'Daily' } })
    if (people) t.append('context', { ...x, kind: 'channel', since: null, people, problem: null })
    t.append('run.started', { ...x, helper: 'h1', agent: 'claude', memory: [], with: [], pane: 'w1:p7', term: 'builtin' })
    const file = t.keep('runs', `${id}-q1-h1.jsonl`, `${JSON.stringify({ role: 'user', text: `Dana: Wintergreen ${k}` })}\n`)
    t.append('run.finished', { ...x, helper: 'h1', end: 'finished', agent: 'claude', pane: 'w1:p7', term: 'builtin', transcript: { file, bytes: 80 } })
    t.append('draft', { ...x, text: 'A quiet day.', auto: false, sources: [] })
  }
  // Somebody forgotten, Bridge AI stopped before they were told; and one who was.
  const cut = bot('Cut', { auto: true }), told = bot('Told', { auto: true })
  for (const id of [cut, told]) {
    const t = traceOf(id)
    got(t, id, 1, DANA, '!forget me', { how: 'command' })
    t.append('forget.started', { ...at(id, 1), person: DANA, by: 'Dana', items: [] })
    t.append('forgotten', { person: DANA, says: 'Done: I\'ve deleted what I remembered about you.', memory: 0, context: 0, pointers: 0, events: 1, transcripts: 0, by: 'Dana', convs: [] })
    if (id === told) t.append('sent', { ...at(id, 1), kind: 'command', how: 'told', text: 'Done: I\'ve deleted what I remembered about you.', posted: '5.0' })
  }

  d = makeFrontDesk({ delegate, fleet: async () => ({ agents: [] }), resolve: async (p) => p, installed: async () => [], you: () => 'Tester', keepMemory: async (id, item, at_) => { if (full) throw Object.assign(new Error('no room'), { code: 'ENOSPC' }); return keepBotMemory(item.text, { bot: id, of: store.get(id)?.name, item, n: at_, copy: true }) } })
  for (const b of store.list()) d.add(b.id, channel(b.id))
  const types = (id, from = 0) => events(id).slice(from).map((e) => e.type)

  await part('Stopped before they were told', async () => {
    ok(await until(() => posted.some((x) => x.bot === cut), 5000, 50) && /^Done: /.test(posted.find((x) => x.bot === cut).text) && !posted.some((x) => x.bot === told), 'forgotten, then Bridge AI stopped before they were told: told as it starts, once', posted)
  })

  // ---------- Whose command it is ----------
  const passedOn = { consult: { by: chief, name: 'Chief', q: `${chief}-q1`, conv: 'C0LAUNCH:1.0', people: [SAM, DANA] } }
  await part('Asked by a Chief', async () => {
    for (const text of ['!forget me', ' ! Forget me ', '!stop', '!mute', 'approve 2 abc123', 'push 2 abc123']) {
      const from = events(mk).length
      const heard = await say(mk, SAM, text, { ...passedOn, reply: null })
      const e = events(mk).slice(from)
      const answer = e.find((x) => x.type === 'consult.answered')?.text || ''
      ok(!heard && !e.some((x) => /^(forget|forgotten|settings|memory)/.test(x.type)) && /only counts when Sam says it to Marketing themselves/.test(answer), `"${text.trim()}" in what a Chief asks: not done, and the Chief hears why`, e.map((x) => [x.type, x.text]))
    }
    ok(kept(mk).some((x) => x.id === note.id) && /Cobblestone/.test(events(mk)[0].text) && !(store.get(mk).muted || []).length, 'nothing of Sam\'s is gone, and nothing\'s muted', [kept(mk), events(mk)[0]])
  })
  await part('Handed on', async () => {
    const from = events(mk).length
    const a = await say(mk, SAM, '!forget me', { handed: { by: chief, name: 'Chief', also: [] } })
    const b = await say(mk, SAM, '!forget me\n\n(Chief handed this to you: Sam wants to be forgotten)', { handed: { by: chief, name: 'Chief', also: [], people: [SAM] } })
    ok([a, b].every((x) => /only counts when you say it to me yourself/.test(x)) && !types(mk, from).some((x) => /^forg/.test(x)) && kept(mk).length === 1, 'handed on by a bot, with its note or without: not done, and Sam is told to say it themselves', [a, b, types(mk, from)])
  })
  await part('A scheduled post', async () => {
    const from = events(mk).length
    const e = await d.scheduled(mk, { routine: 'r1', name: 'Daily', channel: { id: P.id, name: 'launch' }, text: '!forget me' }).then(() => null, (x) => x.message)
    ok(/A scheduled post can't give Marketing a command/.test(e || '') && !types(mk, from).some((x) => /^forg/.test(x)), 'a scheduled post\'s words: not done, and its routine says why', [e, types(mk, from)])
  })
  await part('A test, and an app', async () => {
    store.save(mk, { askers: [SAM] })
    const from = events(mk).length
    await d.tryIt(mk, { text: '!forget me', as: SAM.id, program: true })
    const test = await until(() => events(mk).slice(from).find((e) => e.type === 'sent')?.text, 3000, 50)
    const app = await say(mk, SAM, '!forget me', { typed: false })
    ok(/This is a test, so nobody was forgotten/.test(test || '') && /That came from an app/.test(app) && !types(mk, from).some((x) => /^forg/.test(x)) && kept(mk).length === 1, 'asked in a test as Sam, or posted by an app as Sam: not done, and it says so', [test, app])
  })
  await part('Said by them', async () => {
    const said = await say(mk, SAM, '!forget me')
    ok(/I've deleted what I remembered about you \(1 thing\)/.test(said) && !kept(mk).length && !filesWith('Cobblestone').length, 'typed by Sam: done', [said, filesWith('Cobblestone')])
  })
  await part('By name', async () => {
    const pick = (names, text) => { const l = names.map((name, i) => ({ id: `b${i + 1}`, name })); const r = namedAt(text, l); return r && [names[Number(r.bot.slice(1)) - 1], r.rest] }
    const near = ['Sales Bot', 'Sales-Bot', 'Sáles Bot']
    ok(near.every((x) => pick(near, `${x}: !forget me`)?.join('|') === `${x}|!forget me`) && pick(near, 'sales-bot: hi')?.[0] === 'Sales-Bot', 'names that differ by a hyphen or an accent: the one written', near.map((x) => pick(near, `${x}: !forget me`)))
    ok(!pick(['ガイド', 'Sales'], 'ask bot: !forget me') && pick(['ガイド', 'Sales'], 'ガイド: !forget me')?.[0] === 'ガイド', '"ask bot" is nobody\'s name')
    ok(pick(['Pricing Desk'], 'Pricing Desk! Thanks')?.[1] === 'Thanks' && pick(['Pricing Desk'], 'Pricing Desk! Great, what now?')?.[1] === 'Great, what now?' && pick(['Pricing Desk'], 'Pricing Desk !status')?.[1] === '!status' && pick(['Yahoo!'], 'Yahoo! !status')?.[1] === '!status', 'a name and an exclamation mark is no command', pick(['Pricing Desk'], 'Pricing Desk! Thanks'))
  })

  await part('Handed on to a bot that\'s answering', async () => {
    const said = await say(busy, DANA, 'undo 12', { thread: '1.0', reply: { channel: P.id, thread: '1.0' }, handed: { by: chief, name: 'Chief', also: [], people: [DANA] } })
    ok(d.get(`${busy}-q1`)?.state === 'answering' && events(busy).find((e) => e.type === 'refused')?.q === `${busy}-q2` && /“undo 12” only counts when you say it to me yourself/.test(said), 'Dana\'s "undo 12", handed on while it answers Sam: refused, and Sam\'s answer goes on', [d.get(`${busy}-q1`)?.state, said])
  })
  await part('A plain reply', async () => {
    const said = await say(thread, DANA, '!forget me', { mention: false, thread: '1.0', reply: { channel: P.id, thread: '1.0' } })
    ok(/^Done: /.test(said) && types(thread).includes('forgotten') && !filesWith('Foxglove launch').length, '!forget me as a plain reply in its own thread: a command, not a question', [said, types(thread)])
  })

  // ---------- Whose words ----------
  const waits = (x) => /1 thing I noted may be about you, or repeat what you said: I've stopped using it, and asked Tester to look and to delete it if it is\./.test(x) && !/^Done/.test(x)
  const aside = (x, ...who) => x?.state === 'proposed' && who.every((p) => x.doubt?.includes(p.id))
  await part('Learned from somebody else', async () => {
    const r = {}
    for (const [k, id] of Object.entries(ids)) {
      const { edit } = cases[k][2]
      if (edit) await d.decide(`${id}-q2`, { send: true, text: edit, by: 'Tester' })
      const was = kept(id).length
      const said = await say(id, DANA, '!forget me')
      r[k] = { was, said, now: kept(id)[0] || null, e: events(id).filter((e) => e.type === 'forgotten')[0] }
    }
    const looks = (x) => x.was === 1 && aside(x.now, DANA) && x.e.doubts === 1 && waits(x.said)
    const stays = (x) => x.was === 1 && x.now?.state === 'kept' && !x.now.doubt && !x.e.doubts && /^Done: /.test(x.said)
    ok(looks(r.paraphrase) && looks(r.otherwise), 'a note made for Sam after Dana had spoken there, in other words or with none of theirs: set aside, and never Done', [r.paraphrase, r.otherwise])
    ok(looks(r.short), 'with only short words of Dana\'s: set aside', r.short)
    ok(looks(r.elsewhere), 'with words somebody has said elsewhere too: set aside', r.elsewhere)
    ok(looks(r.files), 'one that may be from your files, though Dana had asked about it: not deleted, set aside', r.files)
    ok(looks(r.greek) && looks(r.script), 'in Greek, and in a script without spaces: not deleted, set aside', [r.greek, r.script])
    ok(looks(r.named), 'made where Dana never spoke, with their name in it: set aside', r.named)
    ok(r.correction.now?.state === 'kept' && r.correction.now.doubt?.includes(DANA.id) && /1 thing Tester wrote for me may be about you, or repeat what you said: I've asked them to look\./.test(r.correction.said) && !/^Done/.test(r.correction.said), 'your correction of an answer to Sam there: stays in use, and is yours to look at', r.correction)
    ok(stays(r.first) && stays(r.apart) && stays(r.mine), 'made before Dana had said a word, or where Dana never spoke: it stays, whatever words it shares, and it\'s Done', [r.first, r.apart, r.mine])
    const id = ids.files
    const soon = await say(id, DANA, '!forget me')
    ok(waits(soon) && aside(kept(id)[0], DANA), 'asked again before you\'ve looked, their words long blanked: still not Done', soon)
    ok(d.memory.whoAsked(id, kept(id)[0]).join() === 'Dana', 'and it says who asked', d.memory.whoAsked(id, kept(id)[0]))
    d.memory.keep(id, r.files.now.id)
    const last = await say(id, DANA, '!forget me')
    ok(kept(id)[0]?.state === 'kept' && !kept(id)[0].doubt && /^Done: /.test(last), 'kept once you\'ve looked: it isn\'t asked again', [kept(id), last])
  })
  await part('A list of words', async () => {
    const said = await say(list, DANA, '!forget me')
    ok(kept(list).length === 3 && kept(list).every((x) => aside(x, DANA)) && /3 things I noted may be about you/.test(said) && !/^Done/.test(said), 'somebody who had written a list of words first deletes nothing with it', [said, kept(list)])
  })
  await part('Given what Dana taught', async () => {
    const said = await say(given, DANA, '!forget me')
    ok(kept(given).length === 1 && aside(kept(given)[0], DANA) && /\(1 thing\)/.test(said) && waits(said), 'a note from an answer that was given what Dana taught, elsewhere: set aside; what Dana taught is gone', [said, kept(given)])
  })
  await part('Given an earlier answer that had read Dana', async () => {
    const said = await say(passed, DANA, '!forget me')
    const [a, b, c] = kept(passed)
    ok(aside(a, DANA) && aside(b, DANA) && c.state === 'kept' && !c.doubt && /2 things I noted may be about you/.test(said), 'a note from a later answer to Sam that was given it: set aside, whether the record says which it was given or not; Omar\'s stays', [said, a, b, c])
  })
  await part('What Sam calls things', async () => {
    const has = () => pointers.list().map((x) => [x.words, !!x.doubt])
    const uses = async () => (await pointers.forBot({ bot: names, folders: [path.join(process.env.HOME, 'files')], person: SAM, place: { kind: 'dm' } })).map((x) => x.words).sort()
    const was = await uses()
    const said = await say(names, DANA, '!forget me')
    ok(was.length === 3 && waits(said) && JSON.stringify(has()) === '[["price list",false],["northern numbers",true]]' && (await uses()).join() === 'price list', 'a name for a file in Dana\'s own words goes, Sam\'s own stays, and one nobody had said is set aside', [was, said, has(), await uses()])
    await pointers.remove('p3')
    const mid = await say(names, DANA, '!forget me')
    await trash.purge(trash.waiting('pointer')[0].id)
    const last = await say(names, DANA, '!forget me')
    ok(/is in Tester's Recently Deleted/.test(mid) && !/^Done/.test(mid) && /^Done: /.test(last) && !filesWith('northern numbers').length && filesWith('price list').length, 'deleted by you: it waits in Recently Deleted, then goes from the record too, and it\'s Done', [mid, last, filesWith('northern numbers')])
  })
  await part('Two people about one note', async () => {
    const one = await say(both, DANA, '!forget me')
    d.memory.keep(both, kept(both)[0].id)
    const two = await say(both, EVE, '!forget me')
    const x = kept(both)[0]
    ok(waits(one) && waits(two) && aside(x, EVE) && !x.doubt.includes(DANA.id) && d.memory.whoAsked(both, x).join() === 'Eve', 'you keep it for Dana, then Eve asks: you\'re asked for Eve, and Eve isn\'t told Done', [one, two, x])
    const then = await say(both, DANA, '!forget me')
    ok(/^Done: /.test(then), 'and Dana, for whom you\'ve looked, is', then)
  })
  await part('You look, and delete it', async () => {
    const one = await say(again, DANA, '!forget me')
    const had = filesWith('Larkspur')
    d.memory.remove(again, kept(again)[0].id, { by: 'Tester' })
    const gone = await until(() => !filesWith('Larkspur').some((f) => f.includes(again)), 5000, 50)
    const told = posted.length
    const two = await say(again, DANA, '!forget me')
    ok(waits(one) && had.filter((f) => f.includes(again)).length >= 3 && gone && /^Done: /.test(two) && posted.length === told + 1, 'its lines in the record and the copy of the answer it was given to go as you delete it; asked again, Done is true', [one, had, filesWith('Larkspur'), two])
    ok(traceOf(again).verify?.().ok !== false && events(again).some((e) => e.type === 'forgotten' && e.agreed), 'and the record says so, and holds')
  })
  await part('Many at once', async () => {
    const one = await say(many, DANA, '!forget me')
    const all = kept(many).filter((x) => x.doubt)
    const t0 = Date.now()
    for (const x of all) d.memory.remove(many, x.id, { by: 'Tester' })
    const took = Date.now() - t0
    const gone = await until(() => !filesWith('Figwort').some((f) => f.includes(many)), 8000, 50)
    const passes = events(many).filter((e) => e.type === 'forgotten' && e.agreed)
    ok(all.length === 120 && /120 things I noted may be about you/.test(one) && gone && passes.length <= 2 && !passes.at(-1).more && took < 5000, 'a hundred and twenty deleted one after the other: their words go from the record in a pass or two, not one for each', [one, all.length, took, passes.length, filesWith('Figwort')])
    ok(/^Done: /.test(await say(many, DANA, '!forget me')) && traceOf(many).verify?.().ok !== false, 'and then it\'s Done, and the record holds')
  })
  await part('You look, and change it', async () => {
    const id = ids.short
    d.memory.edit(id, kept(id)[0].id, 'Payroll: ask Priya')
    d.memory.keep(id, kept(id)[0].id)
    const gone = await until(() => !filesWith('got the sack').some((f) => f.includes(id)), 5000, 50)
    const said = await say(id, DANA, '!forget me')
    ok(gone && kept(id)[0]?.text === 'Payroll: ask Priya' && kept(id)[0].state === 'kept' && /^Done: /.test(said), 'what it said before you changed it goes from the record, and yours stays', [filesWith('got the sack'), kept(id), said])
  })
  await part('Said by somebody else too', async () => {
    await say(same, DANA, 'remember that the launch is on 5 May')
    await say(same, SAM, 'remember the launch is on 5 May')
    await say(mineToo, DANA, 'remember that the launch is on 5 May')
    d.memory.add(mineToo, { kind: 'channel', of: P.id, ofName: 'launch', text: 'The launch is on 5 May' })
    const [one, two] = [await say(same, DANA, '!forget me'), await say(mineToo, DANA, '!forget me')]
    const [a, b] = [kept(same), kept(mineToo)]
    ok(a.length === 1 && a[0].state === 'kept' && a[0].from?.person?.id === SAM.id && !a[0].also && /^Done: .*1 thing I also know from somebody else stays, as theirs\./.test(one), 'taught by Dana and by Sam: it stays, as Sam\'s', [one, a])
    ok(b.length === 1 && b[0].state === 'kept' && b[0].source === 'owner' && !b[0].from && /^Done: /.test(two), 'and as yours, when you had added it too', [two, b])
    const sam = await say(same, SAM, '!forget me')
    ok(!kept(same).length && /\(1 thing\)/.test(sam) && !filesWith('5 May').some((f) => f.includes(same)), 'then Sam asks: gone, from every file', [sam, filesWith('5 May')])
  })
  await part('One you had deleted', async () => {
    const item = kept(binned)[0]
    const e = await keepBotMemory(item.text, { bot: binned, of: 'x', item, n: 0 })
    const said = await say(binned, DANA, '!forget me')
    await trash.restore(e, { by: 'Tester' })
    ok(/1 thing that may be about you, or repeat what you said, is in Tester's Recently Deleted: I don't use it, and it goes from there within 30 days\./.test(said) && !/^Done/.test(said) && aside(kept(binned)[0], DANA), 'in Recently Deleted already: said, and restored it waits for you to look', [said, kept(binned)])
  })
  await part('From before the record begins', async () => {
    d.prune?.(pruned)
    const said = await say(pruned, DANA, '!forget me')
    ok(!/Foxglove/.test(JSON.stringify(events(pruned))) && kept(pruned)[0]?.state === 'kept' && !/^Done/.test(said) && /1 thing I remember is from before my record begins, so I can't tell whether it came from what you said: ask Tester to look\./.test(said), 'its month is gone from the record: said, never Done', [said, kept(pruned)])
  })
  await part('A memory that couldn\'t be read', async () => {
    const said = await say(broken, DANA, '!forget me')
    ok(!/^Done/.test(said) && /A file of what I remembered can't be read, so I can't tell whether you're in it: ask Tester to delete it\./.test(said) && events(broken).find((e) => e.type === 'forgotten').broken?.[0]?.endsWith('memory.broken-1700000000000.json'), 'set aside in a file of its own: said, never Done, and the record says which file', [said, events(broken).at(-2)])
  })
  if (process.platform !== 'win32') await part('A memory that can\'t be written', async () => {
    const id = stuck
    fs.chmodSync(dirOf(id), 0o500) // (its record, in a folder of its own, can)
    const no = await say(id, DANA, '!forget me')
    fs.chmodSync(dirOf(id), 0o700)
    const was = kept(id)[0]
    const then = await say(id, DANA, '!forget me')
    ok(/^Not all of it/.test(no) && was && !was.doubt && waits(then) && aside(kept(id)[0], DANA), 'one that may be about them, in a memory that couldn\'t be written: not all of it, and set aside the next time', [no, was, then, kept(id)[0]])
  })
  await part('Your corrections of answers to them', async () => {
    await d.decide(`${own}-q1`, { send: true, text: 'At 9, and at 10 on Sundays.', by: 'Tester' })
    const was = kept(own)
    const said = await say(own, DANA, '!forget me')
    const bin = (await trash.list()).filter((x) => x.kind === 'botmemory')
    ok(/Snapdragon/.test(was[0]?.text) && !kept(own).length && !filesWith('Snapdragon').some((f) => f.includes(own)) && /\(0 things\)/.test(said) && !/^Done/.test(said) && /1 thing that may be about you, or repeat what you said, is in Tester's Recently Deleted/.test(said) && bin.length === 1 && /“…”, the answer is: “At 9, and at 10 on Sundays\.”/.test(bin[0].title), 'gone with what Dana asked, and your answer waits in Recently Deleted: Dana is told so, not Done', [said, bin, filesWith('Snapdragon')])
    await trash.restore(bin[0].id)
    const again2 = await say(own, DANA, '!forget me')
    ok(/At 9/.test(kept(own)[0]?.text) && kept(own)[0].doubt && /1 thing Tester wrote for me may be about you/.test(again2) && !/^Done/.test(again2), 'restored, it\'s in use again, as yours, and asks you to look', [kept(own), again2])
    d.memory.keep(own, kept(own)[0].id)
    const last = await say(own, DANA, '!forget me')
    ok(/At 9/.test(kept(own)[0]?.text) && /^Done: /.test(last), 'and once you\'ve kept it, it stays when Dana says it again', [kept(own), last])
  })
  await part('A correction there\'s no room for', async () => {
    full = true
    await d.decide(`${noRoom}-q1`, { send: true, text: 'At 9, and at 10 on Sundays.', by: 'Tester' })
    const said = await say(noRoom, DANA, '!forget me')
    full = false
    const x = kept(noRoom)[0]
    ok(/“…”, the answer is: “At 9, and at 10 on Sundays\.”/.test(x?.text) && x.doubt?.includes(DANA.id) && !x.from && !filesWith('Snapdragon').length && !/^Done/.test(said), 'Recently Deleted can\'t take it: it stays in its memory, without what Dana asked, for you to look at', [said, x, filesWith('Snapdragon')])
  })

  // ---------- What a scheduled post had read ----------
  await part('Scheduled posts', async () => {
    const left = (k) => filesWith(`Wintergreen ${k}`)
    const had = ['now', 'before', 'others'].map((k) => left(k).length)
    const now = await say(posts.now, DANA, '!forget me')
    ok(had.every((x) => x === 1) && !left('now').length && /^Done: /.test(now), 'one that had read what Dana said: its copies go, and it\'s Done', [had, left('now'), now])
    const before = await say(posts.before, DANA, '!forget me')
    ok(left('before').length === 1 && !/^Done/.test(before) && /Posts I was scheduled to write before may have read what you said/.test(before), 'one from before, that doesn\'t say whose messages it read: said, never Done', before)
    const others = await say(posts.others, DANA, '!forget me')
    ok(left('others').length === 1 && /^Done: /.test(others), 'and one that had read only Sam\'s stays', others)
  })
  ok([chief, mk, own, noRoom, list, given, passed, names, both, again, same, mineToo, binned, busy, thread, ...Object.values(ids), ...Object.values(posts)].every((id) => traceOf(id).verify?.().ok !== false), 'every record still holds')
} catch (e) { ok(false, 'ran to its end', String(e.stack || e).slice(0, 900)) }
await sleep(100)
process.exit(done().fail ? 1 : 0)
