// Whose a command is, and whose the words are that !forget me deletes (server/frontdesk.js, botforget.js,
// botmemory.js, connhub.js namedAt), at the desk itself: in a folder of the test's own, with a stand-in
// channel, and no agent, no Slack and no browser.
//   A command only counts as somebody says it to the bot themselves: not in what a Chief asks it, in what
//   a bot hands on, in a scheduled post's words, in a test, nor as an app posts it in their name; nor does
//   "approve 1". Whoever waits hears why. By name, it's the bot whose name is written, and a command.
//   What it learned from somebody else's question goes only where most of its words were theirs alone:
//   what you wrote is never deleted for that, and one that may repeat them is yours to look at. Your
//   corrections of what it answered them wait in Recently Deleted, without what they had asked.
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
// (As index.js has it.)
const keepBotMemory = trash.records('botmemory', { out: () => {}, back: ({ bot, item, n }) => { d.memory.putBack(bot, item, n, { by: 'Tester' }); return { bot } }, view: (e) => ({ of: e.data.of }) })

const OWNER = { id: 'U0OWNER', name: 'Tester' }, DANA = { id: 'U0DANA', name: 'Dana' }, SAM = { id: 'U0SAM', name: 'Sam' }
const P = { id: 'C0LAUNCH', kind: 'channel', name: 'launch', private: false }
const posted = []
const delegate = new Proxy({ list: () => {}, get: () => null, launched: async () => {}, scrub: () => [], drop: async () => {}, shut: () => {}, tabOf: (h) => h.title, sessionsOf: () => [], add: () => { throw new Error('no agent here') } }, { get: (t, k) => t[k] ?? (() => null) })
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
  // [what Dana said in the thread, what Sam asked, what the bot noted from its answer to Sam or you corrected it to]
  const cases = {
    correction: ['Thanks, that was a quick answer', 'When does the shop open?', { edit: 'At 9, and at 10 on Sundays.' }],
    everyday: ['asked answer', 'What is our VAT number?', { edit: 'GB 123 4567 89' }],
    inside: ['It is over there', 'Where do I send invoices?', { note: 'Invoices are therefore sent to accounts' }],
    repeats: ['The Foxglove budget is final', 'Who signs refunds?', { edit: 'Priya, but for the Foxglove ones.' }],
    may: ['The Foxglove budget is final', 'Who signs refunds?', { note: 'Priya signs refunds for Foxglove and every customer' }],
    theirs: ['The Foxglove budget is final', 'What is new?', { note: 'The Foxglove budget is final' }],
    said: ['Foxglove slips a week', 'Is Foxglove late?', { note: 'Foxglove is late' }],
    its: ['And the Foxglove one?', 'Which one?', { note: 'The Foxglove one' }, 'It is the Foxglove one.'],
    script: ['启动代码是冬青', '现在怎么样？', { note: '代码是冬青' }],
  }
  const ids = {}
  for (const [k, [dana, sam, what, before]] of Object.entries(cases)) {
    const id = ids[k] = bot(`Desk ${k}`, { memory: 'auto', auto: false })
    const t = traceOf(id)
    if (before) { got(t, id, 9, SAM, 'Hello'); t.append('draft', { ...at(id, 9), text: before, auto: false, sources: [] }) }
    got(t, id, 1, DANA, dana)
    got(t, id, 2, SAM, sam)
    if (what.note) {
      const item = makeMemory(dirOf(id)).add({ kind: 'bot', text: what.note, source: 'remember', from: { q: `${id}-q2`, conv: 'C0LAUNCH:1.0', person: SAM }, keep: true, by: 'kept straight away' }).item
      t.append('memory.proposed', { ...at(id, 2), item: { id: item.id, kind: 'bot', of: null, ofName: null, text: item.text, source: 'remember', state: 'kept' }, by: 'Desk' })
    }
    t.append('draft', { ...at(id, 2), text: 'I am not sure.', auto: false, sources: [] })
  }
  const stuck = bot('Desk stuck', { memory: 'auto', auto: false })
  {
    const t = traceOf(stuck)
    got(t, stuck, 1, DANA, 'The Foxglove budget is final')
    got(t, stuck, 2, SAM, 'Who signs refunds?')
    const item = makeMemory(dirOf(stuck)).add({ kind: 'bot', text: 'Priya signs refunds for Foxglove and every customer', source: 'remember', from: { q: `${stuck}-q2`, conv: 'C0LAUNCH:1.0', person: SAM }, keep: true, by: 'kept straight away' }).item
    t.append('memory.proposed', { ...at(stuck, 2), item: { id: item.id, kind: 'bot', of: null, ofName: null, text: item.text, source: 'remember', state: 'kept' }, by: 'Desk' })
  }
  const own = bot('Desk own', { memory: 'auto', auto: false })
  got(traceOf(own), own, 1, DANA, 'When does the Snapdragon shop open?')
  traceOf(own).append('draft', { ...at(own, 1), text: 'I am not sure.', auto: false, sources: [] })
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

  d = makeFrontDesk({ delegate, fleet: async () => ({ agents: [] }), resolve: async (p) => p, installed: async () => [], you: () => 'Tester', keepMemory: (id, item, at_) => keepBotMemory(item.text, { bot: id, of: store.get(id)?.name, item, n: at_, device: null }) })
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

  // ---------- Whose words ----------
  await part('Learned from somebody else', async () => {
    const r = {}
    for (const [k, id] of Object.entries(ids)) {
      const { edit } = cases[k][2]
      if (edit) await d.decide(`${id}-q2`, { send: true, text: edit, by: 'Tester' })
      const was = kept(id).length
      const said = await say(id, DANA, '!forget me')
      r[k] = { was, said, now: kept(id)[0] || null, e: events(id).filter((e) => e.type === 'forgotten')[0] }
    }
    const stays = (x) => x.was === 1 && x.now?.state === 'kept' && !x.now.doubt && !x.e.doubts && /^Done: /.test(x.said)
    ok(stays(r.correction) && stays(r.everyday), 'your correction of an answer to Sam stays, whatever everyday words Dana had said, and it\'s Done', [r.correction, r.everyday])
    ok(stays(r.inside), 'a word of Dana\'s inside another word is no match', r.inside)
    ok(r.repeats.now?.state === 'kept' && r.repeats.now.doubt && r.repeats.e.doubts === 1 && !/^Done/.test(r.repeats.said) && /1 thing I remember .+ may repeat what you said: I've asked Tester to look/.test(r.repeats.said), 'your correction that may repeat Dana: kept as it is, you\'re asked to look, and Dana is told', r.repeats)
    ok(r.may.now?.state === 'proposed' && r.may.now.doubt && r.may.e.doubts === 1 && !/^Done/.test(r.may.said), 'one it noted that only may repeat Dana: not deleted, and given to no agent until you keep it', r.may)
    ok(r.theirs.was === 1 && !r.theirs.now && /\(1 thing\)/.test(r.theirs.said), 'one that is Dana\'s words: gone', r.theirs)
    ok(r.script.was === 1 && !r.script.now, 'in a script without spaces too', r.script)
    ok(stays(r.said) && stays(r.its), 'words Sam said as well, or the bot had said before Dana did, aren\'t Dana\'s', [r.said, r.its])
    const id = ids.may
    const soon = await say(id, DANA, '!forget me')
    ok(!/^Done/.test(soon) && /1 thing I remember .+ may repeat what you said/.test(soon) && kept(id)[0]?.doubt, 'asked again before you\'ve looked, their words long blanked: still not Done', soon)
    d.memory.keep(id, r.may.now.id)
    const again = await say(id, DANA, '!forget me')
    ok(kept(id)[0]?.state === 'kept' && !kept(id)[0].doubt && /^Done: /.test(again), 'kept once you\'ve looked: it isn\'t asked again', [kept(id), again])
  })
  if (process.platform !== 'win32') await part('A memory that can\'t be written', async () => {
    const id = stuck
    fs.chmodSync(dirOf(id), 0o500) // (its record, in a folder of its own, can)
    const no = await say(id, DANA, '!forget me')
    fs.chmodSync(dirOf(id), 0o700)
    const was = kept(id)[0]
    const then = await say(id, DANA, '!forget me')
    ok(/^Not all of it/.test(no) && was && !was.doubt && !/^Done/.test(then) && /may repeat what you said/.test(then) && kept(id)[0]?.doubt, 'one that may repeat them, in a memory that couldn\'t be written: not all of it, and you\'re asked the next time', [no, was, then, kept(id)])
  })
  await part('Your corrections of answers to them', async () => {
    await d.decide(`${own}-q1`, { send: true, text: 'At 9, and at 10 on Sundays.', by: 'Tester' })
    const was = kept(own)
    const said = await say(own, DANA, '!forget me')
    const bin = (await trash.list()).filter((x) => x.kind === 'botmemory')
    ok(/Snapdragon/.test(was[0]?.text) && !kept(own).length && !filesWith('Snapdragon').length && /^Done: /.test(said) && bin.length === 1 && /“…”, the answer is: “At 9, and at 10 on Sundays\.”/.test(bin[0].title), 'gone with what Dana asked, and your answer waits in Recently Deleted without it', { was, said, bin, left: filesWith('Snapdragon') })
    await trash.restore(bin[0].id)
    const again = await say(own, DANA, '!forget me')
    ok(/At 9/.test(kept(own)[0]?.text) && /^Done: /.test(again), 'restored, it\'s yours, and stays when Dana says it again', [kept(own), again])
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
  ok([chief, mk, own, ...Object.values(ids), ...Object.values(posts)].every((id) => traceOf(id).verify?.().ok !== false), 'every record still holds')
} catch (e) { ok(false, 'ran to its end', String(e.stack || e).slice(0, 900)) }
await sleep(100)
process.exit(done().fail ? 1 : 0)
