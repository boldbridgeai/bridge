// Where else a bot's conversations are kept (BR-479): copies from a version before, whose record
// doesn't say which terminal they were in; the files people sent with a question still waiting; a
// history deleted, the bot put back, and deleted again; the words in what it passed on to another
// bot, in what it learned from them (given to somebody else since, too), in a question of somebody
// else's they joined, and in the names of their files; and a bot's old terminal in herdr, whose number
// is an agent of yours now. After "!forget me" or Delete its activity history none of it is left, or
// they're told what may be. With the stand-in Slack and Claude Code, in the test's own folders.
import fs from 'node:fs'
import path from 'node:path'
import { checks, until, sleep } from '../lib/harness.mjs'
import { botKit, M, OWNER } from '../lib/bots.mjs'
import { forgetKit, search } from '../lib/forget.mjs'

const { ok, done } = checks('bots-forget-copies')
const DONE = /^Done: I've deleted what I remembered about you/
const unix = process.platform !== 'win32'

let t = null
try {
  // ---------- From a version before ----------
  // Its record had no terminal for a run, and what was answered was in the bots' task list too.
  t = await forgetKit('bots-forget-copies')
  // (Bridge AI started again on what that version would have kept, its helpers off the list since: it
  // keeps the latest 80. also(): what else changes meanwhile.)
  const asBefore = (also = () => {}) => t.kit.restart(() => {
    const dir = path.join(t.D, 'bots', 'b1', 'trace')
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.jsonl'))) {
      const lines = fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean).map((l) => { const e = JSON.parse(l); if (e.type.startsWith('run.')) { delete e.pane; delete e.term; delete e.cli } return JSON.stringify(e) })
      fs.writeFileSync(path.join(dir, f), `${lines.join('\n')}\n`)
    }
    const file = path.join(t.D, 'chief-helpers.json')
    const j = JSON.parse(fs.readFileSync(file, 'utf8'))
    const tasks = path.join(t.D, 'front-desk', 'state', 'tasks.md')
    let md = fs.readFileSync(tasks, 'utf8')
    for (const h of j.helpers) if (h.said?.text) md = md.replace(new RegExp(`^(- .*<!-- id:${h.task} .*)$`, 'm'), `$1\n  Outcome: ${h.said.text.replace(/\s+/g, ' ')}`)
    fs.writeFileSync(tasks, md)
    j.helpers = []
    fs.writeFileSync(file, JSON.stringify(j))
    also()
  })
  {
    const a = await t.ask('U0DANA', `${M} What about Quillfeather? [answer Marrowbone is ten.]`)
    await t.ask('U0DANA', `${M} !new`, { thread: a.ts }) // (its terminal closed: among the closed agents)
    const s = await t.ask('U0SAM', `${M} What about Cobblestone? [answer Hollyhock is ten.]`)
    await t.ask('U0SAM', `${M} !new`, { thread: s.ts })
    await sleep(1500)
    await asBefore()
    await t.connected()
    const where = (w) => t.find(w).filter((f) => !f.startsWith('bots/'))
    ok(['termchat.json', 'archive.json', 'tasks.md'].every((f) => where('Marrowbone').concat(where('Quillfeather')).some((x) => x.endsWith(f))), 'conversations from a version before, in the terminals\' words, the closed agents and the task list', { q: where('Quillfeather'), a: where('Marrowbone') })
    const said = await t.forgetMe()
    const at = await t.none(['Quillfeather'])
    ok(!at && !where('Marrowbone').length && DONE.test(said), 'found and deleted, though the record doesn\'t say where they were', { said, at, answer: where('Marrowbone') })
    ok(['termchat.json', 'archive.json', 'tasks.md'].every((f) => where('Hollyhock').concat(where('Cobblestone')).some((x) => x.endsWith(f))), 'and Sam\'s, from the same time, stay', { q: where('Cobblestone'), a: where('Hollyhock') })
  }
  // One that can't be told from somebody else's: left, and said.
  {
    await t.ask('U0DANA', `${M} What about Larkspur? [answer Thistledown is ten.]`)
    await sleep(1500)
    // (What went into its terminal cut short: a bot's, from then, and nothing in it to say which question's.)
    await asBefore(() => {
      const file = path.join(t.D, t.find('Larkspur').find((x) => x.endsWith('termchat.json')))
      const j = JSON.parse(fs.readFileSync(file, 'utf8'))
      for (const l of Object.values(j)) for (const x of l) if (x.text.includes('Larkspur')) Object.assign(x, { text: '----- question from Dana -----\nWhat about' })
      fs.writeFileSync(file, JSON.stringify(j))
      const arch = path.join(t.D, 'archive.json')
      fs.writeFileSync(arch, JSON.stringify(JSON.parse(fs.readFileSync(arch, 'utf8')).filter((x) => !/Thistledown/.test(x.preview))))
    })
    await t.connected()
    const said = await t.forgetMe()
    ok(!/Done/.test(said) && /^I've deleted what I remembered about you/.test(said) && /Copies of older conversations may still be on Tester's computer: I can't tell which were ours\./.test(said), 'one that can\'t be told from somebody else\'s is left, and they aren\'t told it\'s done', said)
    await t.app('/bots/b1', null, 'DELETE')
    const r = await t.app('/bots/b1/history', null, 'DELETE').catch((e) => ({ error: e.message }))
    ok(r.older === true && (await t.api('/bots')).deleted.find((x) => x.id === 'b1')?.older === true && !(await t.none(['Cobblestone', 'Hollyhock'])), 'its activity history deleted: Sam\'s older copies go too, and it says older ones may be left', { r, left: t.find('Cobblestone') })
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(t?.kit.log().slice(-3000))
} finally { await t?.stop() }

try {
  // ---------- Deleted with an answer waiting, put back, and deleted again ----------
  t = await forgetKit('bots-forget-again', { set: { auto: false, trustYou: false } })
  fs.writeFileSync(path.join(t.kit.home, 'notes', 'on.md'), 'x')
  await t.slack.ask({ user: 'U0DANA', text: `${M} What of Quillfeather? [make larkspur.txt Larkspur] [pointer the Foxglove doc => ~/notes/on.md] [answer Marrowbone.]`, files: [{ name: 'Hollyhock.txt', content: 'Cobblestone' }] })
  const d = await t.draftOf('Quillfeather')
  const words = ['Quillfeather', 'Larkspur', 'larkspur', 'Foxglove', 'Marrowbone', 'Hollyhock', 'Cobblestone']
  // (Codex is given the files in a folder of the question's own.)
  await t.app('/bots/b1/settings', { answerers: ['agent:codex'], fallback: false })
  await t.slack.ask({ user: 'U0DANA', text: `${M} And Wickerwork?`, files: [{ name: 'Pennywhistle.txt', content: 'Snapdragon' }] })
  const d2 = await t.draftOf('Wickerwork')
  words.push('Wickerwork', 'Pennywhistle', 'Snapdragon')
  ok(d?.files?.length === 1 && d2 && ['Cobblestone', 'Larkspur', 'Snapdragon'].every((w) => t.find(w).some((f) => f.startsWith('front-desk/'))) && t.find('Foxglove').includes('pointers.json'), 'two answers wait, with the files Dana sent and the one it made, and it noted what Dana calls something', { d: d?.files, Cobblestone: t.find('Cobblestone'), Larkspur: t.find('Larkspur'), Snapdragon: t.find('Snapdragon'), Foxglove: t.find('Foxglove') })
  const r = await t.app('/bots/b1?history=1', undefined, 'DELETE')
  const at = await t.none(words)
  ok(r.ok && !r.historyLeft && !at, 'the bot deleted with its history: none of the files, nor what it noted, is left', { left: r.historyLeft, at })
  const kept = (await t.app('/trash')).items.find((x) => x.kind === 'bot')
  await t.app('/trash/restore', { ids: [kept.id] })
  await t.app('/bots/b1/tokens', { appToken: 'xapp-test', botToken: 'xoxb-test' })
  await t.app('/bots/b1/settings', { paused: false, answerers: ['agent:claude'], auto: true, trustYou: true })
  await t.connected()
  const x = await t.ask('U0DANA', `${M} What of Nightshade? [answer Goldenrod.]`)
  ok(/Goldenrod/.test(x.said || ''), 'put back, it answers again', x.said)
  await sleep(1000)
  if (unix) {
    const cache = path.join(t.D, 'cache')
    fs.chmodSync(cache, 0o500)
    const r2 = await t.app('/bots/b1?history=1', undefined, 'DELETE').catch((e) => ({ error: e.message }))
    fs.chmodSync(cache, 0o700)
    ok(r2.historyLeft === true && !(await t.api('/bots')).deleted.find((y) => y.id === 'b1')?.cleared && t.find('Nightshade').length > 0, 'deleted again where a copy can\'t be: it says its history isn\'t all gone, whatever was deleted the time before', { r2: { ok: r2.ok, historyLeft: r2.historyLeft, error: r2.error }, cleared: (await t.api('/bots')).deleted.find((y) => y.id === 'b1')?.cleared })
    await t.app('/bots/b1/history', null, 'DELETE').catch(() => {})
    ok(!(await t.none(['Nightshade', 'Goldenrod'])), 'and all of it goes the next time', t.find('Nightshade'))
  }
  // A file they sent that can't be deleted as its session ends.
  if (unix) {
    await t.app('/trash/restore', { ids: [(await t.app('/trash')).items.find((y) => y.kind === 'bot').id] })
    await t.app('/bots/b1/tokens', { appToken: 'xapp-test', botToken: 'xoxb-test' })
    await t.app('/bots/b1/settings', { paused: false, answerers: ['agent:claude'], auto: true, trustYou: true })
    await t.connected()
    await t.ask('U0DANA', `${M} What's in this? [answer A list.]`, { files: [{ name: 'list.txt', content: 'Hawthorn' }] })
    const at = t.find('Hawthorn').find((f) => /front-desk\/sessions\/.*list\.txt$/.test(f)) || ''
    const dir = path.dirname(path.join(t.D, at))
    if (at) fs.chmodSync(dir, 0o500)
    const said = await t.forgetMe()
    const stuck = t.find('Hawthorn')
    if (at && fs.existsSync(dir)) fs.chmodSync(dir, 0o700)
    ok(!!at && stuck.includes(at) && !DONE.test(said) && /couldn't delete/.test(said), 'a file they sent that can\'t be deleted: they\'re told not all of it could be', { at, stuck, said })
    const again = await t.forgetMe()
    ok(!t.find('Hawthorn').length && DONE.test(again), 'asked again once it can be: deleted, and Done', { left: t.find('Hawthorn'), again })
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(t?.kit.log().slice(-3000))
} finally { await t?.stop() }

// ---------- What it passed on, learned and called their files ----------
let k = null
try {
  k = await botKit('bots-forget-passed', { folders: ['marketing', 'notes'] })
  const { kit, slack, posted, startsOf, briefOf } = k
  const D = kit.data
  const find = (w) => search(w, D)
  fs.writeFileSync(path.join(kit.home, 'notes', 'on.md'), 'x')
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/agents/catalog')
  const C = (await kit.api('/connections', { platform: 'slack', name: 'tester_bot' })).id
  await kit.app(`/connections/${C}/tokens`, { appToken: 'xapp-test', botToken: 'xoxb-test' })
  for (const n of ['Chief', 'Marketing']) await kit.api('/bots', { name: n, description: n === 'Chief' ? 'Answers first, and passes things on' : 'The launch plan and campaigns' })
  const ids = Object.fromEntries((await kit.api('/bots')).bots.map((x) => [x.name, x.id]))
  await kit.app(`/connections/${C}`, { owner: OWNER, defaults: [{ id: 'C0LAUNCH', name: 'launch', bot: ids.Chief }] }, 'PATCH')
  const set = { answerIn: 'thread', askers: [{ id: 'U0DANA', name: 'Dana' }, { id: 'U0SAM', name: 'Sam' }, { id: 'U0EVE', name: 'Eve' }], auto: true, trustYou: true, memory: 'auto' }
  await kit.app(`/bots/${ids.Chief}/settings`, { ...set, readsFrom: ['~/notes'] })
  await kit.app(`/bots/${ids.Marketing}/settings`, { ...set, readsFrom: ['~/marketing'] })
  await until(async () => (await kit.api(`/connections/${C}`)).state === 'connected', 20000)
  await kit.app(`/connections/${C}`, { chief: ids.Chief }, 'PATCH')
  await sleep(1500)
  const thread = (ts, re) => until(async () => (await posted()).filter((x) => x.thread_ts === ts).map((x) => x.text).find((x) => re.test(x)), 40000)
  const evs = (n) => k.events(ids[n])
  // Which of these words a bot still has, and where: in its own record and memory, the pointers, and
  // the note for your agents (its: only); else in any file at all.
  const has = (words, n = null) => Object.fromEntries(words.map((w) => [w, find(w).filter((f) => !n || f.startsWith(`bots/${ids[n]}/`) || f === 'pointers.json' || f.startsWith('for-agents/'))]).filter(([, l]) => l.length))
  const goneFrom = async (words, n, ms = 10000) => { await until(() => !Object.keys(has(words, n)).length, ms); return has(words, n) }
  const q1 = await slack.ask({ user: 'U0DANA', text: `${M} What about Quillfeather? [ask-bot Marketing What of Quillfeather and Larkspur?] [remember the launch is Foxglove] [remember-me likes Hollyhock] [pointer the Thistledown doc => ~/notes/on.md] [answer Asked.]` })
  const got1 = await thread(q1.ts, /Asked/)
  const q2 = await slack.ask({ user: 'U0DANA', text: `${M} Send me the Nightshade brief [hand-to Marketing Dana wants the Buttercup brief] [answer Handed on.]` })
  const got2 = await thread(q2.ts, /Handed on|handed/i)
  const q3 = await slack.ask({ user: 'U0DANA', text: `${M} See the file [answer Seen.]`, files: [{ name: 'Pennywhistle.txt', content: 'Wickerwork' }, { name: 'plan.txt', content: 'Wickerwork' }] })
  const got3 = await thread(q3.ts, /Seen/)
  // (Sam's, after: given what it learned from Dana, and with a file that has the name one of Dana's has.)
  const s1 = await slack.ask({ user: 'U0SAM', text: `${M} When is the Cobblestone launch? [answer Soon, says Primrose.]`, files: [{ name: 'plan.txt', content: 'Bluebell' }] })
  const gotS = await thread(s1.ts, /Primrose/)
  const plans = (ts) => evs('Chief').filter((e) => e.type === 'run.started' && e.ts === ts).flatMap((e) => (e.attached || []).map((x) => x.name))
  ok(gotS && startsOf('Cobblestone launch').some((x) => /Foxglove/.test(briefOf(x))) && plans(s1.ts).includes('plan.txt') && plans(q3.ts).includes('plan.txt'), 'Sam asks it something, and its agent is given what it learned from Dana', { gotS, given: startsOf('Cobblestone launch').map((x) => briefOf(x).slice(-500)), plans: [plans(s1.ts), plans(q3.ts)] })
  const q4 = await slack.ask({ user: 'U0DANA', text: `${M} !what do you know about me` })
  await sleep(2500)
  const W = ['Quillfeather', 'Larkspur', 'Foxglove', 'Hollyhock', 'Thistledown', 'Nightshade', 'Buttercup', 'Pennywhistle', 'Wickerwork']
  ok(got1 && got2 && got3 && W.every((w) => find(w).length), 'Dana\'s words in what Chief passed on, noted, remembered and was sent', { got1, got2, got3, none: W.filter((w) => !find(w).length), q4: q4.ts })
  const bye = await slack.ask({ user: 'U0DANA', text: `${M} !forget me` })
  const said = await thread(bye.ts, /./) || ''
  await sleep(2500)
  const left = has(W, 'Chief')
  ok(!Object.keys(left).length, 'all of them go from Chief\'s record, its memory and the pointers: the question it asked for Dana, its note, their file\'s name', left)
  // (What only it had, their files, is nowhere at all. Marketing read the rest in the channel.)
  ok(!Object.keys(await goneFrom(['Pennywhistle', 'Wickerwork'])).length, 'nor is what they sent it in any file at all', has(['Pennywhistle', 'Wickerwork']))
  ok(evs('Chief').some((e) => e.type === 'received' && e.ts === s1.ts && /Cobblestone/.test(e.text || '')) && evs('Chief').some((e) => e.type === 'sent' && /Primrose/.test(e.text || '')) && plans(s1.ts).includes('plan.txt') && !plans(q3.ts).includes('plan.txt'), 'and Sam\'s own question, answer and file\'s name stay, though Dana\'s file had the same name', { plans: [plans(s1.ts), plans(q3.ts)] })
  ok(/Marketing has what you said too, in its own record\. I can't pass this on for you: say !forget me to it yourself\./.test(said) && /with my answers and any files I made\./.test(said) && find('Larkspur').some((f) => f.startsWith(`bots/${ids.Marketing}/`)), 'and they\'re told Marketing has it too, as its record isn\'t Chief\'s to change', said)
  const a = await kit.api(`/bots/${ids.Chief}/activity`)
  ok(a.check?.ok !== false && a.trace?.ok !== false && !JSON.stringify(a).includes('changed or taken out'), 'the record still holds', { check: a.check, trace: a.trace })
  const bye2 = await slack.ask({ user: 'U0DANA', text: `${M} Marketing: !forget me` })
  const said2 = await thread(bye2.ts, /./) || ''
  ok(DONE.test(said2) && !/Chief has/.test(said2) && !Object.keys(await goneFrom(W)).length, 'said to Marketing by name, in a channel that\'s Chief\'s: not one file has a word of Dana\'s now, what Sam\'s agent was given with them', { said2, left: has(W) })

  // ---------- In a question of Sam's that Eve joined ----------
  // Eve adds a line to each while it works: what Chief makes of it goes to Marketing (handed on with a
  // note, and asked), and is learned.
  const joins = async (sam, eve) => {
    const q = await slack.ask({ user: 'U0SAM', text: `${M} ${sam} [work 6] [answer Looked.]` })
    await until(() => evs('Chief').some((e) => e.type === 'run.started' && e.ts === q.ts), 30000)
    await sleep(1500)
    await slack.ask({ user: 'U0EVE', thread: q.ts, text: `${M} ${eve}` })
    return q
  }
  const E = ['Snapdragon', 'Goldenrod', 'Wintergreen', 'Moonflower']
  const j1 = await joins('About the Marigold budget', 'and Snapdragon too [hand-to Marketing Sam and Eve want Snapdragon in it]')
  const handed = await until(() => evs('Marketing').find((e) => e.type === 'sent' && e.ts === j1.ts), 60000)
  const j2 = await joins('About the Columbine list', 'and Goldenrod, the code is Wintergreen [ask-bot Marketing What of Goldenrod?] [remember the code is Wintergreen] [pointer the Moonflower doc => ~/notes/on.md]')
  const asked = await thread(j2.ts, /Looked/)
  await sleep(2500)
  ok(handed && asked && ['Chief', 'Marketing'].every((n) => ['Snapdragon', 'Goldenrod'].every((w) => Object.keys(has([w], n)).length)) && find('Wintergreen').includes(`bots/${ids.Chief}/memory.json`) && find('Moonflower').includes('pointers.json'), 'Eve joins two of Sam\'s questions: Chief hands one on and asks Marketing for the other, and learns from what Eve said', { handed: !!handed, asked, at: has(E) })
  // (Marketing doesn't answer Eve any more: it would refuse a !forget me of theirs.)
  await kit.app(`/bots/${ids.Marketing}/settings`, { askers: set.askers.filter((x) => x.id !== 'U0EVE') })
  const byeE = await slack.ask({ user: 'U0EVE', text: `${M} !forget me` })
  const saidE = await thread(byeE.ts, /./) || ''
  const K = E.filter((x) => x !== 'Wintergreen')
  await goneFrom(K, 'Chief')
  ok(!Object.keys(has(K, 'Chief')).length, 'Eve forgotten: gone from Chief\'s record, its note, its question and the pointers', has(K, 'Chief'))
  const its = async () => (await kit.app(`/bots/${ids.Chief}/memory`)).items.find((x) => /Wintergreen/.test(x.text))
  const w = await its()
  ok(w?.state === 'proposed' && w.askedBy?.length === 1 && !/^Done/.test(saidE) && /1 thing I noted may be about you/.test(saidE), 'what it noted from Sam\'s question is set aside for you, and Eve is told', [w, saidE])
  await kit.app(`/bots/${ids.Chief}/memory/${w?.id}`, null, 'DELETE')
  await goneFrom(E, 'Chief')
  ok(!Object.keys(has(E, 'Chief')).length, 'deleted by you: not a word of Eve\'s is left of it either', has(E, 'Chief'))
  ok(/Marketing has what you said too, in its own record, and doesn't answer you: ask Tester about it\./.test(saidE), 'they\'re told Marketing has it too, and whom to ask, as it doesn\'t answer Eve', saidE)
  ok(evs('Chief').some((e) => e.type === 'received' && e.ts === j1.ts && /Marigold/.test(e.text || '')) && evs('Chief').some((e) => e.type === 'received' && e.ts === j2.ts && /Columbine/.test(e.text || '')), 'and Sam\'s two questions stay')
  await kit.app(`/bots/${ids.Marketing}/settings`, { askers: set.askers })
  const byeM = await slack.ask({ user: 'U0EVE', text: `${M} Marketing: !forget me` })
  const saidM = await thread(byeM.ts, /./) || ''
  ok(DONE.test(saidM) && !/Chief has/.test(saidM) && !Object.keys(await goneFrom(E)).length, 'then said to Marketing, not one file has a word of Eve\'s', { saidM, left: has(E) })
  const kept = evs('Marketing').find((e) => e.type === 'received' && e.ts === j1.ts && e.person?.id === 'U0SAM')
  ok(/Marigold/.test(kept?.text || '') && !/handed this to you/.test(kept?.text || ''), 'what Sam asked stays in Marketing\'s record, without the note Chief made of what Eve said', kept?.text)
  const both = [await kit.api(`/bots/${ids.Chief}/activity`), await kit.api(`/bots/${ids.Marketing}/activity`)]
  ok(both.every((y) => y.check?.ok !== false && y.trace?.ok !== false && !JSON.stringify(y).includes('changed or taken out')), 'and both records still hold', both.map((y) => ({ check: y.check, trace: y.trace })))
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(k?.kit.log().slice(-3000))
} finally { await k?.kit.stop(); await k?.slack.stop() }

// ---------- Run in herdr then, in Bridge AI's own terminals now ----------
try {
  t = await forgetKit('bots-forget-herdr')
  await t.ask('U0DANA', `${M} What about Quillfeather? [answer Marrowbone.]`)
  await sleep(1500)
  await t.app('/bots/b1/settings', { paused: true })
  await t.kit.restart(() => {
    // (That run as herdr ran it, ten days ago, in the terminal an agent of yours has the number of now.)
    const dir = path.join(t.D, 'bots', 'b1', 'trace')
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.jsonl'))) fs.writeFileSync(path.join(dir, f), `${fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean).map((l) => { const e = JSON.parse(l); if (/^run\.(started|finished)$/.test(e.type)) Object.assign(e, { pane: 'w9:p9', term: 'herdr' }); return JSON.stringify(e) }).join('\n')}\n`)
    const helpers = path.join(t.D, 'chief-helpers.json')
    fs.writeFileSync(helpers, JSON.stringify({ ...JSON.parse(fs.readFileSync(helpers, 'utf8')), helpers: [] }))
    const file = path.join(t.D, t.find('Quillfeather').find((x) => x.endsWith('termchat.json')))
    const j = JSON.parse(fs.readFileSync(file, 'utf8'))
    const [key] = Object.entries(j).find(([, l]) => l.some((x) => x.text.includes('Quillfeather')))
    const later = Date.now() + 3600000
    j['w9:p9'] = [...j[key], { id: 'yours1', text: 'Mine about Cobblestone', at: new Date(later).toISOString(), in: later, opening: true }]
    delete j[key]
    fs.writeFileSync(file, JSON.stringify(j))
  })
  await t.app('/bots/b1/settings', { paused: false })
  await t.connected()
  const said = await t.forgetMe()
  ok(!(await t.none(['Quillfeather'])) && t.find('Cobblestone').some((x) => x.endsWith('termchat.json')) && !/^Done/.test(said), 'a run from when herdr ran agents: its own words go, yours to an agent with that number since stay, and they\'re told a copy may be left, as its terminal can\'t be seen now', { said, yours: t.find('Cobblestone'), left: t.find('Quillfeather') })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(t?.kit.log().slice(-3000))
} finally { await t?.stop() }
process.exit(done().fail ? 1 : 0)
