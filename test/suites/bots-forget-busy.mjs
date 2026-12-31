// Someone says "!forget me" (or a bot's activity history is deleted) while the bot is busy (BR-479):
// with questions of theirs waiting their turn, just asked or being answered, someone else's answer
// under way or waiting to be sent, a terminal's number given to the next agent as it closes (herdr
// does), and Bridge AI killed part way. What's theirs is gone and stays gone, nothing of theirs is
// answered after, and nobody else loses an answer, a file or an agent, nor what they add to a question
// while it's answered. With the stand-in Slack, Claude Code and Codex, in the test's own folders.
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { checks, until, sleep, TEST } from '../lib/harness.mjs'
import { M, M2 } from '../lib/bots.mjs'
import { forgetKit } from '../lib/forget.mjs'

const { ok, done } = checks('bots-forget-busy')
const DONE = /^Done: I've deleted what I remembered about you/

let t = null
try {
  // ---------- Theirs: waiting their turn, just asked, being answered ----------
  t = await forgetKit('bots-forget-busy', { set: { limits: { atOnce: 1 } } })
  {
    const a = await t.ask('U0DANA', `${M} First about Quillfeather [work 20] [answer Marrowbone.]`, { wait: 0 })
    await t.started(a.ts)
    const b = await t.ask('U0DANA', `${M} Second about Larkspur [answer Thistledown.]`, { wait: 0 })
    ok(!!(await until(() => t.events().some((e) => e.type === 'queued'), 20000)), 'one question of Dana\'s being answered, one waiting its turn')
    const said = await t.forgetMe()
    const at = await t.none(['Quillfeather', 'Larkspur'], 3000)
    ok(DONE.test(said) && !at, 'both end first: done, and none of either is left', { said, at })
    await sleep(6000)
    const later = await t.none(['Quillfeather', 'Larkspur'], 500)
    ok(!later && !(await t.inThread(a.ts)).some((x) => /Marrowbone/.test(x.text)) && !(await t.inThread(b.ts)).some((x) => /Thistledown/.test(x.text)), 'and neither is answered after', { later, a: (await t.inThread(a.ts)).map((x) => x.text), b: (await t.inThread(b.ts)).map((x) => x.text) })
  }
  await t.app('/bots/b1/settings', { limits: { atOnce: 3 } })
  for (const [w, gap] of [['Foxglove', 0], ['Nightshade', 120], ['Hollyhock', 250], ['Snapdragon', 700]]) {
    const a = await t.ask('U0DANA', `${M} About ${w} [answer ${w}ish.]`, { wait: 0 })
    if (gap) await sleep(gap)
    const said = await t.forgetMe()
    await sleep(5000)
    const at = await t.none([w], 500)
    ok(DONE.test(said) && !at && !(await t.inThread(a.ts)).some((x) => x.text.includes(w)), `asked ${gap} ms before: it doesn't start, and none of it is left`, { said, at, thread: (await t.inThread(a.ts)).map((x) => x.text) })
  }
  // A message of theirs meanwhile waits until it's over, then is a new one like any other.
  {
    const a = await t.ask('U0DANA', `${M} And Goldenrod? [work 20] [answer Elderflower.]`, { wait: 0 })
    await t.started(a.ts)
    const bye = await t.ask('U0DANA', `${M} !forget me`, { wait: 0 })
    const n = await t.ask('U0DANA', `${M} Is Marigold new? [answer Primrose.]`)
    const said = (await until(async () => (await t.inThread(bye.ts)).at(-1)?.text, 40000)) || ''
    const evs = t.events()
    const heard = evs.findIndex((e) => e.type === 'received' && /Marigold/.test(e.text || ''))
    ok(DONE.test(said) && /Primrose/.test(n.said || '') && heard > evs.findLastIndex((e) => e.type === 'forgotten') && !(await t.none(['Goldenrod'])), 'a question of theirs that comes meanwhile waits until it\'s over, then is answered as a new one', { said, n: n.said, heard, over: evs.findLastIndex((e) => e.type === 'forgotten'), left: t.find('Goldenrod') })
    ok(DONE.test(await t.forgetMe()) && !(await t.none(['Marigold'])), '(forgotten too, once they say so again)')
  }

  // ---------- Someone else's, under way: it goes on, and what it had read goes after ----------
  // (Codex's answers wait for you, whatever Send Answers says: you send it.)
  const has = async (ts, its, words, who) => {
    const d = who === 'codex' ? await until(() => t.events().find((e) => e.type === 'draft' && its(e) && /^Done/.test(e.text || '')), 60000) : null
    // (It may repeat what Dana said, so it isn't sent the first time: you're told to look at it.)
    if (d) for (const no of [true, false]) { const r = await t.app(`/bots/questions/${d.q}`, { send: true, text: words }); if (no !== /^Not sent yet: Dana has asked to be forgotten since/.test(r.item?.problem || '')) return null }
    return until(async () => (await t.inThread(ts)).find((y) => y.text.includes(words)), who === 'codex' ? 15000 : 60000)
  }
  for (const who of ['claude', 'codex']) {
    if (who === 'codex') await t.app('/bots/b1/settings', { answerers: ['agent:codex'], fallback: false })
    const [word, his] = who === 'claude' ? ['Buttercup', 'Cobblestone'] : ['Wickerwork', 'Pennywhistle']
    const root = await t.slack.ask({ user: 'U0SAM', text: 'The report, anyone?' })
    await t.slack.ask({ user: 'U0DANA', text: `I keep mine under ${word}`, thread: root.ts }) // (to no bot)
    const x = await t.ask('U0SAM', `${M} I want the ${his} report [work 9] [answer Here is the ${his} one.]`, { wait: 0, thread: root.ts })
    await t.started(x.at)
    await sleep(1500)
    const said = await t.forgetMe()
    ok(!/^Done/.test(said) && /I'm still writing an answer for someone else that has read some of what you said\. Its copies go once it's finished\./.test(said) && t.find(word).length > 0, `${who}: someone else's answer that read what Dana said is under way: they're told so, and what's left`, said)
    const got = await has(root.ts, (e) => e.ts === x.at, `Here is the ${his} one.`, who)
    ok(!!got && !(await t.inThread(root.ts)).some((y) => /stopped/i.test(y.text)), `${who}: it isn't stopped, and Sam has the answer`, (await t.inThread(root.ts)).map((y) => y.text))
    const at = await t.none([word], 20000)
    ok(!at && t.find(his).length > 0, `${who}: then its copies of what Dana said go too, and Sam's own question stays in the record`, { at, his: t.find(his) })
  }
  // The same, and Sam adds a line to it before it's finished: both are answered, by an agent that has
  // none of what Dana said.
  for (const who of ['claude', 'codex']) {
    await t.app('/bots/b1/settings', { answerers: [`agent:${who}`], fallback: false })
    const [word, one, two] = who === 'claude' ? ['Silverthorn', 'Bluebell', 'Harebell'] : ['Whitethorn', 'Campion', 'Speedwell']
    const root = await t.slack.ask({ user: 'U0SAM', text: 'The plans, anyone?' })
    await t.slack.ask({ user: 'U0DANA', text: `Mine are under ${word}`, thread: root.ts }) // (to no bot)
    const x = await t.ask('U0SAM', `${M} I want the ${one} plan [work 9] [answer Both plans are here.]`, { wait: 0, thread: root.ts })
    await t.started(x.at)
    await sleep(1500)
    const said = await t.forgetMe()
    const add = await t.slack.ask({ user: 'U0SAM', text: `${M} And the ${two} plan`, thread: root.ts })
    const joined = await until(() => t.events().find((e) => e.type === 'received' && e.ts === add.ts), 10000)
    const q = joined?.q
    const got = await has(root.ts, (e) => e.q === q, 'Both plans are here.', who)
    const runs = t.events().filter((e) => e.type === 'run.started' && e.q === q)
    const last = runs.at(-1)
    ok(/I'm still writing an answer for someone else/.test(said) && joined?.joined === true, `${who}: Sam adds a line to an answer under way that had read what Dana said, once Dana is forgotten`, { said, joined: joined && { q, joined: joined.joined } })
    ok(!!got && !t.events().some((e) => e.type === 'stopped' && e.q === q) && t.events().some((e) => e.type === 'sent' && e.q === q && e.kind === 'answer') , `${who}: Sam still has an answer: it isn't dropped without a word`, { thread: (await t.inThread(root.ts)).map((y) => y.text), sent: t.events().filter((e) => e.q === q).map((e) => `${e.type}${e.why ? `: ${e.why}` : ''}`) })
    ok(runs.length === 2 && !last.from && !last.resumed && last.with.length === 2 && last.with.includes(add.ts), `${who}: by an agent started afresh, given Sam's question and what Sam added`, runs.map((r) => ({ from: r.from, resumed: r.resumed, with: r.with })))
    if (who === 'claude') { const b = t.startsOf(two).at(-1); ok(!!b && t.briefOf(b).includes(one) && !t.briefOf(b).includes(word), 'claude: its brief has both of Sam\'s lines, and nothing Dana said', b && t.briefOf(b).slice(-600)) }
    const at = await t.none([word], 20000)
    ok(!at && t.find(one).length > 0 && t.find(two).length > 0, `${who}: then what Dana said is gone from its copies too, and Sam's own two lines stay`, at)
  }
  await t.app('/bots/b1/settings', { answerers: ['agent:claude'], fallback: true })

  // ---------- Someone else's, waiting for you with a file ----------
  await t.app('/bots/b1/settings', { auto: false, trustYou: false })
  {
    const waits = async (name) => {
      const root = await t.slack.ask({ user: 'U0SAM', text: 'The report, anyone?' })
      await t.slack.ask({ user: 'U0DANA', text: 'Mine is under Columbine', thread: root.ts })
      await t.ask('U0SAM', `${M} Send me ${name} [make ${name}.csv a,b,${name}ish] [answer It is attached: ${name}.csv.]`, { wait: 0, thread: root.ts })
      return { root, d: await t.draftOf(name) }
    }
    const one = await waits('Silverweed')
    const two = await waits('Meadowsweet')
    ok(one.d?.files?.length === 1 && two.d?.files?.length === 1 && t.find('Columbine').length > 0, 'two answers to Sam wait for you, each with a file, both having read what Dana said', { one: one.d?.files, two: two.d?.files })
    const said = await t.forgetMe()
    const at = await t.none(['Columbine'])
    // (What you wrote in place of two answers to Sam above, which had read what Dana said, is yours to look at.)
    const { items } = await t.api('/bots/b1/memory')
    const yours = items.filter((y) => y.doubt)
    ok(!/^Done/.test(said) && /2 things Tester wrote for me may be about you, or repeat what you said: I've asked them to look\./.test(said) && yours.length === 2 && yours.every((y) => y.source === 'edit' && y.state === 'kept') && !at, 'Dana\'s words go, and your corrections of answers that had read them are yours to look at', { said, at, yours })
    await t.app('/bots/b1/memory/settle', { act: 'keep', ids: yours.map((y) => y.id), asked: ['U0DANA'] })
    const then = await t.forgetMe()
    ok(!/^Done/.test(then) && !/may be about you/.test(then) && /2 answers I haven't sent yet may repeat what you said: Tester is told so, and has to look at each before it goes\./.test(then), 'once you\'ve kept those, the two answers still wait: Dana is told, not Done', then)
    const send = (x) => t.app(`/bots/questions/${x.d.id}`, { send: true, text: x.d.draft }).then((r) => r.item?.problem || 'sent', (e) => e.message)
    const warn = (await t.needs()).find((y) => y.id === one.d.id)?.warn
    const first = await send(one)
    await sleep(1500)
    ok(/^Dana has asked to be forgotten since, and this may repeat what they said\.$/.test(warn || '') && /^Not sent yet: Dana has asked/.test(first) && !(await t.inThread(one.root.ts, 'A1')).some((x) => /attached/.test(x.text)), 'each says so in Needs You, and isn\'t sent the first time: you\'re told to look at it', { warn, first })
    await send(one)
    const sent = await until(async () => (await t.inThread(one.root.ts, 'A1')).find((x) => /attached/.test(x.text)), 15000)
    ok(!!sent && t.events().some((e) => e.type === 'file.uploaded' && e.q === one.d.id && e.name === 'Silverweed.csv' && e.ok !== false), 'and Sam\'s answer still has its file when you send it', { sent: sent?.text, up: t.events().filter((e) => e.type === 'file.uploaded') })
    // (One whose file has gone some other way: never sent as if it had it.)
    fs.rmSync(path.join(t.D, 'front-desk', 'out', two.d.id), { recursive: true, force: true })
    await send(two)
    const no = await send(two)
    await sleep(1500)
    ok(/Meadowsweet\.csv/.test(no) && /isn't here any more/.test(no) && !(await t.inThread(two.root.ts, 'A1')).some((x) => /attached/.test(x.text)) && (await t.needs()).some((y) => y.id === two.d.id), 'an answer whose file isn\'t there isn\'t sent as if it was: it says so, and waits for you', { no, thread: (await t.inThread(two.root.ts, 'A1')).map((x) => x.text) })
    await t.app(`/bots/questions/${two.d.id}`, { send: false })
    const last = await t.forgetMe()
    ok(DONE.test(last), 'and once neither waits: Done', last)
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(t?.kit.log().slice(-3000))
} finally { await t?.stop() }

// ---------- A terminal's number given to the next agent, and Bridge AI killed part way ----------
try {
  t = await forgetKit('bots-forget-numbers', { set: { answerers: ['agent:codex'], fallback: false, limits: { atOnce: 3 } }, env: { NODE_OPTIONS: `--import=${pathToFileURL(path.join(TEST, 'stand-ins', 'pane-numbers.mjs')).href}`, BRIDGE_TEST_CLOSE_MS: '400' } })
  // (A name too long for its tab: the tab keeps its question's number, which is what tells it from another.)
  const F = await t.bot('Front Desk for the Whole Company', 2, { answerers: ['agent:codex'], fallback: false })
  {
    const a = await t.ask('U0DANA', `${M} About Quillfeather [work 40]`, { wait: 0 })
    const b = await t.ask('U0DANA', `${M} About Larkspur [work 40]`, { wait: 0 })
    await t.started(a.ts)
    await t.started(b.ts)
    await sleep(3000)
    // (Two at once on the bots' list: Sam's waits for the first place, and takes the number that goes with it.)
    const s = await t.slack.ask({ user: 'U0SAM', text: `${M2} Where is Cobblestone? [work 6]` })
    await until(() => t.json('chief-helpers.json')?.helpers.some((h) => h.from === F && h.state === 'queued'), 10000)
    const numbers = t.json('chief-helpers.json').helpers.filter((h) => h.from === 'b1').map((h) => h.paneId)
    const tab = until(async () => (await t.api('/fleet?all=1')).agents.find((a) => /^Answer: Front Desk/.test(a.tab || ''))?.tab, 60000, 500)
    const said = await t.forgetMe()
    const sam = await until(() => { const h = t.json('chief-helpers.json').helpers.find((x) => x.from === F); return h?.state === 'ended' ? h : null }, 40000)
    const d = await until(() => t.events(F).find((e) => e.type === 'draft' && e.ts === s.ts), 15000)
    if (d?.text) await t.app(`/bots/questions/${d.q}`, { send: true, text: 'Cobblestone is by the gate.' })
    ok(numbers.includes(sam?.paneId) && sam.end === 'finished' && /^Done: You're Front Desk/.test(d?.text || '') && !!(await until(async () => (await t.inThread(s.ts, 'A2')).find((x) => /Cobblestone/.test(x.text)), 15000)), 'someone else\'s agent in a terminal with the number one of Dana\'s had: not closed, and Sam has the answer', { numbers, sam: sam && { paneId: sam.paneId, end: sam.end }, thread: (await t.inThread(s.ts)).map((x) => x.text) })
    const at = await t.none(['Quillfeather', 'Larkspur'])
    ok(DONE.test(said) && !at, 'and none of Dana\'s is left', { said, at })
    ok(/^Answer: Front Desk for the .*…: question 1$/.test(await tab || ''), 'the tab of a bot with a long name keeps its question\'s number', await tab)
  }
  // A bot deleted with its history a moment after it's asked something.
  {
    const s = await t.slack.ask({ user: 'U0SAM', text: `${M2} What of Periwinkle? [work 2]` })
    await until(() => t.events(F).some((e) => e.type === 'received' && e.ts === s.ts), 10000, 5)
    const r = await t.app(`/bots/${F}?history=1`, undefined, 'DELETE').catch((e) => ({ error: e.message }))
    await sleep(6000)
    const at = await t.none(['Periwinkle'], 3000)
    ok(r.ok && !r.historyLeft && !r.older && !at && !(await t.inThread(s.ts, 'A2')).some((x) => /Periwinkle/.test(x.text)) && !(await t.api('/fleet?all=1')).agents.some((a) => /^Answer: Front Desk/.test(a.tab || '')), 'a bot deleted with its history just after it was asked: nothing of it starts, or is left', { r: { ok: r.ok, left: r.historyLeft, error: r.error }, at, thread: (await t.inThread(s.ts)).map((x) => x.text) })
  }
  // Killed after the first of it is deleted, with answers of hers and Sam's still in their terminals.
  {
    await t.app('/bots/b1/settings', { answerers: ['agent:claude'], fallback: true })
    const kept = () => fs.readFileSync(path.join(t.D, 'bots', 'b1', 'memory.json'), 'utf8')
    await t.app('/bots/b1/memory', { kind: 'person', of: 'U0DANA', ofName: 'Dana', text: 'Dana likes Thistledown' })
    const a = await t.ask('U0DANA', `${M} What of Foxglove? [answer Ten.]`)
    const b = await t.ask('U0DANA', `${M} What of Nightshade? [answer Twenty.]`)
    ok(/Ten/.test(a.said || '') && /Twenty/.test(b.said || ''), 'two of Dana\'s answered, each agent still open')
    const bye = await t.ask('U0DANA', `${M} !forget me`, { wait: 0 })
    const part = await until(() => !kept().includes('Thistledown'), 30000, 5)
    await t.kit.crash()
    ok(part && t.find('Foxglove').length > 0, 'Bridge AI killed with part of it deleted', t.find('Foxglove'))
    const at = await t.none(['Thistledown', 'Foxglove', 'Nightshade'], 40000)
    ok(!at, 'started again, it deletes the rest by itself', at)
    const said = await until(async () => (await t.inThread(bye.ts)).at(-1)?.text, 20000)
    ok(DONE.test(said || ''), 'and tells Dana, where they asked', said)
  }
  // The same for a bot's activity history.
  {
    const a = await t.ask('U0SAM', `${M} And Buttercup? [answer Goldenrod.]`)
    const b = await t.ask('U0DANA', `${M} And Hollyhock? [answer Elderflower.]`)
    ok(/Goldenrod/.test(a.said || '') && /Elderflower/.test(b.said || ''), 'both asked it since')
    const open = () => (t.json('front-desk', 'sessions.json')?.sessions || []).filter((s) => s.bot === 'b1' && s.state !== 'closed').length
    const n = open()
    t.app('/bots/b1?history=1', undefined, 'DELETE').catch(() => {})
    const part = await until(() => open() < n, 30000, 5)
    await t.kit.crash()
    ok(n > 1 && part && t.find('Buttercup').length > 0, 'Bridge AI killed as a bot and its history are being deleted', { n, left: t.find('Buttercup') })
    const at = await t.none(['Buttercup', 'Goldenrod', 'Hollyhock', 'Elderflower'], 40000)
    ok(!at && (await t.api('/bots')).deleted?.find((x) => x.id === 'b1')?.cleared, 'started again, it deletes the rest by itself, and says it\'s deleted', at)
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(t?.kit.log().slice(-3000))
} finally { await t?.stop() }
process.exit(done().fail ? 1 : 0)
