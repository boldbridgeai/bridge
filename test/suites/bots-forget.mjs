// What a person said to a bot, looked for in every file of Bridge AI's folder after "!forget me", and
// everyone's after its activity history is deleted (BR-479): none of it is left in any of them, whatever
// keeps it. Someone else's words, another bot's and yours stay. With the stand-in Slack and Claude Code,
// in the test's own folders; the stand-in's own log (its .claude) is told apart, as it stays and the bot
// says so. Also: what you had deleted that waits in Recently Deleted, words of theirs another person's
// question was read with, a file that can't be written (told, and gone the next time), a helper no longer
// on the list, a task from a version before, and Bridge AI killed or restarted in between.
import fs from 'node:fs'
import path from 'node:path'
import { checks, until, sleep, browser, page, phoneFaults, shot, asPerson, openNeeds, TEST } from '../lib/harness.mjs'
import { botKit, openBot, openBots, M } from '../lib/bots.mjs'
import { makeTermChat } from '../../server/termchat.js'

const { ok, done } = checks('bots-forget')
const { slack, kit, connected, posted, draftOf } = await botKit('bots-forget', { folders: ['notes'] })
const { app, api, data: D } = kit
kit.program('codex', fs.readFileSync(path.join(TEST, 'stand-ins', 'codex.cjs'), 'utf8'))
fs.mkdirSync(path.join(kit.home, '.codex'), { recursive: true })
fs.writeFileSync(path.join(kit.home, '.codex', 'auth.json'), JSON.stringify({ tokens: { id_token: 'x', access_token: 'x' } }))
const unix = process.platform !== 'win32'

// Every file under a folder with the word in it, or in its name (read whole, whatever it is).
const search = (word, dir) => {
  const out = []
  const walk = (d) => {
    let list = []
    try { list = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
    for (const x of list) {
      const f = path.join(d, x.name)
      if (x.isDirectory()) { walk(f); continue }
      try { if (x.name.includes(word) || (x.isFile() && fs.readFileSync(f).includes(word))) out.push(path.relative(dir, f).split(path.sep).join('/')) } catch { /* gone meanwhile */ }
    }
  }
  walk(dir)
  return out
}
const find = (word) => search(word, D)
const agentLog = (word) => search(word, path.join(kit.home, '.claude'))
// None of these words in any file (a file being written now is looked at again), or where they are.
const none = async (words, ms = 6000) => {
  const at = () => Object.fromEntries(words.map((w) => [w, find(w)]).filter(([, l]) => l.length))
  return (await until(() => !Object.keys(at()).length, ms)) ? null : at()
}
const SET = { answerIn: 'thread', askers: [{ id: 'U0DANA', name: 'Dana' }, { id: 'U0SAM', name: 'Sam' }], readsFrom: ['~/notes'], auto: true, trustYou: true, memory: 'auto' }
const inThread = async (ts, by) => (await posted()).filter((x) => x.thread_ts === ts && (!by || x.app === by))
// (An answer shows in Slack as it's written: said once it's all there.)
const whole = async (x) => !x?.streamed || !!(await slack.state()).streams.find((s) => s.app === x.app && s.ts === x.ts)?.stopped
// Asked, and what the bot said to it.
const ask = async (user, text, { thread = null, channel = null } = {}) => {
  const n = thread ? (await inThread(thread)).length : 0
  const a = await slack.ask({ user, text, ...(thread ? { thread } : {}), ...(channel ? { channel } : {}) })
  const at = thread || a.ts
  return { ts: at, said: await until(async () => { const l = await inThread(at); return l.length > n && (await whole(l.at(-1))) ? l.at(-1).text : null }, 40000) }
}
const forgetMe = async () => (await ask('U0DANA', `${M} !forget me`)).said || ''
const events = (id = 'b1') => { const dir = path.join(D, 'bots', id, 'trace'); return fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort().flatMap((f) => fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))) }
const read = (...f) => { try { return fs.readFileSync(path.join(D, ...f), 'utf8') } catch { return '' } }
const LOG = /its own log of our conversations on Tester's computer, and I can't delete that/

try {
  await api('/setup', { name: 'Tester' })
  await api('/agents/catalog')
  await api('/bots', { name: 'Helpdesk' })
  await app('/bots/b1/tokens', { appToken: 'xapp-test', botToken: 'xoxb-test' })
  await app('/bots/b1/settings', SET)
  const F = (await api('/bots', { name: 'Front Desk' })).id
  await app(`/bots/${F}/tokens`, { appToken: 'xapp-two', botToken: 'xoxb-two' })
  // (Codex answers for the other one: an agent of its own for each question, not a session.)
  await app(`/bots/${F}/settings`, { ...SET, answerers: ['agent:codex'], fallback: false })
  ok(!!(await connected()) && !!(await connected(F)), 'two bots, connected')

  // ---------- What each keeps ----------
  // Dana's: a question and one more in its thread, what's remembered of them, and one of those deleted.
  // Sam's with the same bot, Dana's with the other one (a direct message: nothing of it around the rest),
  // and yours: a task of the Chief of Staff's and an agent you closed.
  await app('/bots/b1/memory', { kind: 'person', of: 'U0DANA', ofName: 'Dana', text: 'Dana likes Thistledown' })
  const x = await app('/bots/b1/memory', { kind: 'person', of: 'U0DANA', ofName: 'Dana', text: 'Dana likes Foxglove' })
  await app(`/bots/b1/memory/${x.id || x.item?.id}`, null, 'DELETE')
  await app('/bots/b1/memory', { kind: 'person', of: 'U0SAM', ofName: 'Sam', text: 'Sam likes Wickerwork' })
  await api('/chief/tasks', { title: 'Mine about Pennywhistle' })
  const a = await ask('U0DANA', `${M} What does Quillfeather cost? [answer Marrowbone is ten.]`)
  const a2 = await ask('U0DANA', 'And Quillfeather twice? [answer Marrowbone is twenty.]', { thread: a.ts })
  // (Dana says a word to Sam there, to no bot, before Sam asks: read around Sam's question.)
  const root = await slack.ask({ user: 'U0SAM', text: 'Anyone seen Cobblestone?' })
  await slack.ask({ user: 'U0DANA', text: 'I keep mine under Larkspur', thread: root.ts })
  const s = await ask('U0SAM', `${M} Where is Cobblestone? [answer Next to Hollyhock.]`, { thread: root.ts })
  const s2 = await ask('U0SAM', `${M} Cobblestone, still there? [answer Yes, Hollyhock.]`, { thread: s.ts })
  const f = await slack.ask({ user: 'U0DANA', text: 'Who has Nightshade?', dm: true, app: 'A2' })
  const draft = await draftOf('Nightshade')
  ok(/Marrowbone is ten/.test(a.said || '') && /twenty/.test(a2.said || '') && /Hollyhock/.test(s.said || '') && /Hollyhock/.test(s2.said || '') && draft, 'each answered, the other bot\'s waiting for you', [a.said, a2.said, s.said, s2.said, draft, f.ts])
  await sleep(1500) // (what's written a moment after)
  ok(find('Quillfeather').some((y) => y.endsWith('termchat.json')) && find('Quillfeather').includes('chief-helpers.json') && find('Marrowbone').includes('chief-helpers.json') && !find('Marrowbone').includes('front-desk/state/tasks.md') && find('Foxglove').some((y) => y.startsWith('.trash/')) && find('Larkspur').length > 0, 'their words are in what each keeps', { Quillfeather: find('Quillfeather'), Marrowbone: find('Marrowbone'), Foxglove: find('Foxglove'), Larkspur: find('Larkspur') })
  const others = ['Cobblestone', 'Hollyhock', 'Wickerwork', 'Nightshade', 'Pennywhistle']
  // (Of Sam's and the other bot's: their own record, which nothing of Dana's asking may touch.)
  const said = (id, type, who) => events(id).filter((e) => e.type === type && (!who || e.person?.id === who)).map((e) => e.text)
  const kept = () => ({ sam: said('b1', 'received', 'U0SAM'), answers: said('b1', 'sent'), other: JSON.stringify([said(F, 'received'), said(F, 'sent'), read('bots', F, 'people.json')]), chief: read('chief', 'state', 'tasks.md') })
  const before = kept()
  const theirs = ['Quillfeather', 'Thistledown', 'Foxglove', 'Larkspur']

  // ---------- !forget me, where a file can't be written ----------
  if (unix) {
    const cache = path.dirname(path.join(D, find('Quillfeather').find((y) => y.endsWith('termchat.json'))))
    const record = path.join(D, 'bots', 'b1', 'trace')
    for (const d of [cache, record]) fs.chmodSync(d, 0o500)
    const no = await forgetMe()
    for (const d of [cache, record]) fs.chmodSync(d, 0o700)
    ok(/^Not all of it: I couldn't delete your words in my record and the copies of our conversations on Tester's computer just now\. Say !forget me again in a while\./.test(no) && !/are blanked/.test(no) && !/Done/.test(no) && find('Quillfeather').some((y) => y.endsWith('termchat.json')), 'a copy that can\'t be written: they\'re told it isn\'t all gone, and which', no)
    ok(events().filter((e) => e.type === 'forgotten').at(-1)?.copies === 1 && events().filter((e) => e.type === 'forgotten').at(-1).unblanked === true, 'and the record says so', events().filter((e) => e.type === 'forgotten').at(-1))
  }
  // ---------- Bridge AI killed, then !forget me again ----------
  await kit.crash()
  await connected()
  const bye = await forgetMe()
  ok(/^Done: I've deleted what I remembered about you/.test(bye) && /your words in my record are blanked/.test(bye), '!forget me again, after Bridge AI was killed in between: done', bye)
  ok(LOG.test(bye) && agentLog('Quillfeather').length > 0, 'she\'s told that the agent\'s own log stays, and it does', [bye, agentLog('Quillfeather')])
  const at = await none(theirs)
  ok(!at, 'not one file of Bridge AI\'s has a word they said, or what was remembered of them: asked, deleted before, or read around someone else\'s question', at)
  // (What the bot answered them stays in its record, and nowhere else.)
  ok(find('Marrowbone').every((y) => /^bots\/b1\/trace\/[\d-]+\.jsonl$/.test(y)), 'what it answered them is in its record alone', find('Marrowbone'))
  const now = kept()
  ok(before.sam.length >= 2 && JSON.stringify(now.sam) === JSON.stringify(before.sam) && before.answers.every((t) => now.answers.includes(t)) && find('Wickerwork').includes('bots/b1/memory.json'), 'Sam\'s words, what\'s remembered of Sam and what it answered stay', [before.sam, now.sam])
  ok(now.other === before.other && now.chief === before.chief && find('Nightshade').some((y) => y.endsWith('termchat.json')) && find('Nightshade').includes('chief-helpers.json') && (await draftOf('Nightshade', 5000)), 'the other bot\'s and your own aren\'t touched', { Nightshade: find('Nightshade'), Pennywhistle: find('Pennywhistle') })
  await kit.restart()
  await connected()
  await sleep(1500)
  ok(!(await none(theirs)), 'nor after Bridge AI starts again', await none(theirs, 500))

  // ---------- What may be about them ----------
  // Dana says something in a thread. Sam's question there gets an answer of yours, and a note of its own.
  await app('/bots/b1/settings', { auto: false })
  const r2 = await slack.ask({ user: 'U0DANA', text: 'The Saltmarsh budget is final' })
  await slack.ask({ user: 'U0SAM', text: `${M} Who signs refunds? [answer Not sure.] [remember Saltmarsh refunds need a second name]`, thread: r2.ts })
  const d2 = await draftOf('Who signs refunds')
  await app(`/bots/questions/${d2.id}`, { send: true, text: 'Priya does, but for the Saltmarsh ones.' })
  const mem = async () => (await api('/bots/b1/memory')).items
  const mine = async () => (await mem()).find((y) => /Who signs refunds/.test(y.text))
  const its = async () => (await mem()).find((y) => /^Saltmarsh refunds/.test(y.text))
  await until(async () => (await mine())?.state === 'kept' && (await its())?.state === 'kept', 8000)
  const asks = await forgetMe()
  ok(!/^Done/.test(asks) && /1 thing I noted may be about you, or repeat what you said: I've stopped using it, and asked Tester to look and to delete it if it is\. 1 thing Tester wrote for me may be about you, or repeat what you said: I've asked them to look\./.test(asks) && (await mine())?.state === 'kept' && (await its())?.state === 'proposed', 'the note is set aside, your answer stays in use, and Dana is told you\'re asked to look at both', [asks, await mine(), await its()])
  // (One waiting for someone else too, or not what the page showed, isn't settled with them; nor by a program.)
  const waiting = async () => (await mem()).filter((y) => y.doubt)
  const settle = (act, ids, asked = ['U0DANA']) => app('/bots/b1/memory/settle', { act, ids, asked }).then((r) => r, (e) => e.message)
  const both = (await waiting()).map((y) => y.id)
  const no = [await settle('delete', both, []), await settle('delete', both, ['U0SAM']), await api('/bots/b1/memory/settle', { act: 'delete', ids: both, asked: ['U0DANA'] }).then(() => 'let', (e) => e.message)]
  // (Nor is one of them deleted by itself by a program.)
  const one = (await its()).id
  no.push(await api(`/bots/b1/memory/${one}`, null, 'DELETE').then(() => 'let', (e) => e.message))
  ok(/^Only you can delete what Helpdesk remembers/.test(no[3]) && (await its())?.id === one, 'nor is one deleted by a program', no[3])
  ok((await waiting()).length === 2 && no.slice(0, 2).every((x) => /None of those are waiting/.test(x)) && /^Only you can/.test(no[2]), 'settled only for who the page says asked, and only by you', no)
  for (const [phone, mode] of [[false, 'light'], [true, 'light'], [true, 'dark'], [false, 'dark']]) {
    const { b } = await browser()
    const at = `${phone ? 'phone' : 'computer'}, ${mode}`
    const name = `${phone ? '-phone' : ''}-${mode}`
    try {
      const { p, errors } = await page(b, kit.url, { window: kit.windowSecret, mode, theme: mode === 'dark' ? 'midnight' : 'sky', phone })
      await openBot(p, { name: 'Helpdesk', tab: 'memory' })
      const [row, note] = ['Who signs refunds', /^Saltmarsh refunds/].map((x) => p.locator('[data-setting="slack-memory"] li', { hasText: x }))
      await row.waitFor({ timeout: 10000 })
      const group = p.locator('[data-setting="slack-memory"] [data-asked]')
      const said = await group.innerText()
      ok(await group.count() === 1 && /^\S+ asked to be forgotten: 2\b/.test(said) && !/Someone/.test(said) && /This may be about them, or repeat what they said, so Helpdesk doesn't use what it noted itself until you've looked\./.test(said) && await row.getByRole('button', { name: 'Keep' }).isVisible(), `on its page (${at}): what waits, under who asked, with why`, said)
      ok(/Yours, so Helpdesk uses it unless you delete it\./.test(await row.innerText()) && !/Yours, so/.test(await note.innerText()), 'your own words say they\'re in use meanwhile', [await row.innerText(), await note.innerText()])
      const all = group.getByRole('button', { name: 'Delete All' })
      const [k, x] = [await group.getByRole('button', { name: 'Keep All' }).boundingBox(), await all.boundingBox()]
      ok(k && x && Math.abs(k.y - x.y) < 3 && x.x > k.x, 'Keep All and Delete All, beside each other', [k, x])
      if (phone) { const faults = await phoneFaults(p, '.bp.phone .bp-main'); ok(!Object.keys(faults).length, 'on a phone it fits', faults) }
      await group.scrollIntoViewIfNeeded()
      await shot(p, `bots-forget-look${name}`)
      await all.click()
      const sure = p.locator('.mt-dialog')
      const asks = await sure.innerText()
      ok(/^Delete all 2\?/.test(asks) && /1 that Helpdesk noted is deleted for good\./.test(asks) && /1 that you wrote waits in Recently Deleted, where you can restore it\./.test(asks), 'Delete All asks first, and says what can come back', asks)
      if (phone) { const faults = await phoneFaults(p, '.mt-dialog'); ok(!Object.keys(faults).length, 'on a phone the question fits', faults) }
      await shot(p, `bots-forget-look-sure${name}`)
      if (phone || mode === 'light') {
        await sure.getByRole('button', { name: 'Cancel' }).click()
        ok(!(await sure.count()) && (await waiting()).length === 2, 'Cancel: both still wait')
      } else {
        await sure.getByRole('button', { name: 'Delete All' }).click()
        ok(await until(async () => !(await mine()) && !(await its()), 8000), 'Delete All: both are gone', await waiting())
        const saidSo = p.locator('.undo-note', { hasText: 'Deleted 2. Undo brings back the 1 you wrote.' })
        ok(await saidSo.waitFor({ timeout: 8000 }).then(() => true, () => false), 'and it says which can come back', await p.locator('.undo-note').innerText().catch(() => null))
        const lines = () => fs.readdirSync(path.join(D, 'bots', 'b1', 'trace')).filter((f) => f.endsWith('.jsonl')).flatMap((f) => fs.readFileSync(path.join(D, 'bots', 'b1', 'trace', f), 'utf8').split('\n')).filter((l) => /"type":"memory\./.test(l) && /"text":"Saltmarsh refunds/.test(l))
        ok(await until(() => !lines().length, 15000, 250), 'so are its words where the record says it was noted', lines())
        await saidSo.getByRole('button', { name: 'Undo' }).click()
        await row.waitFor({ timeout: 8000 }).catch(() => {})
        ok((await mine())?.doubt && !(await its()) && !(await group.getByRole('button', { name: 'Keep All' }).count()), 'Undo: yours is back, and still waits; alone, it has only its own Keep', await mem())
        // (Dropped in To Keep, it goes where it goes from here.)
        const r = await asPerson(kit)(`/memory/review/b.b1/${(await mine()).id}/drop`, {})
        ok(r.kept && !(await mine()), 'dropped in To Keep, it waits in Recently Deleted too', r)
        await app('/trash/restore', { ids: [r.kept] })
        await row.waitFor({ timeout: 10000 })
        await row.getByRole('button', { name: 'Keep' }).click()
        ok(!!(await until(async () => { const y = await mine(); return y && !y.doubt && y.state === 'kept' }, 8000)), 'Keep: it\'s yours, and isn\'t asked again')
        await p.locator('.bp .sb-tabs [data-tab="activity"]').click()
        await p.locator('.bp summary', { hasText: 'Changes to it' }).click({ timeout: 10000 })
        const line = p.locator('.bp', { hasText: '2 more may be about them: look at them in Memory' })
        ok(await line.first().waitFor({ timeout: 10000 }).then(() => true, () => false), 'its activity says so', await p.locator('.bp').first().innerText().then((y) => y.slice(0, 900)))
        await shot(p, 'bots-forget-activity')
      }
      ok(!errors.length, 'no error on the page', errors)
    } finally { await b.close() }
  }
  ok(/^Done: /.test(await forgetMe()), 'asked again: Done')
  // Two more, looked at in Memory's To Keep.
  await app('/bots/b1/settings', { auto: true })
  const r3 = await slack.ask({ user: 'U0DANA', text: 'The Saltmarsh invoice is late' })
  for (const x of ['Saltmarsh invoices go to Priya', 'Saltmarsh pays in March']) await ask('U0SAM', `${M} Noted? [answer Noted.] [remember ${x}]`, { thread: r3.ts })
  await until(async () => (await mem()).filter((y) => /^Saltmarsh (invoices|pays)/.test(y.text)).length === 2, 8000)
  const third = await forgetMe()
  ok((await waiting()).length === 2 && !/^Done/.test(third), 'two more wait', [third, await mem()])
  for (const [phone, mode] of [[false, 'dark'], [true, 'dark'], [false, 'light'], [true, 'light']]) {
    const { b } = await browser()
    const at = `${phone ? 'phone' : 'computer'}, ${mode}`
    try {
      const { p, errors } = await page(b, `${kit.url}/?keep=1`, { window: kit.windowSecret, mode, theme: mode === 'dark' ? 'midnight' : 'sky', phone })
      const group = p.locator('.mk-view .mk-group', { hasText: 'asked to be forgotten' })
      await group.waitFor({ timeout: 20000 })
      ok(/^\S+ asked to be forgotten: 2\b/.test(await group.innerText()) && await group.getByRole('button', { name: 'Delete All' }).isVisible(), `in To Keep (${at}): the same, under who asked`, await group.innerText())
      if (phone) { const faults = await phoneFaults(p, '.mk-view'); ok(!Object.keys(faults).length, 'on a phone it fits', faults) }
      await group.scrollIntoViewIfNeeded()
      await shot(p, `bots-forget-tokeep${phone ? '-phone' : ''}-${mode}`)
      if (phone && mode === 'light') {
        await group.getByRole('button', { name: 'Keep All' }).click()
        ok(await until(async () => !(await waiting()).length, 8000) && (await mem()).filter((y) => /^Saltmarsh (invoices|pays)/.test(y.text) && y.state === 'kept').length === 2, 'Keep All: both are kept, and in use', await mem())
        ok(await group.waitFor({ state: 'detached', timeout: 8000 }).then(() => true, () => false), 'and off the list')
      }
      ok(!errors.length, 'no error on the page', errors)
    } finally { await b.close() }
  }
  ok(/^Done: /.test(await forgetMe()), 'and once you\'ve kept them: Done')

  // ---------- An answer to Sam you haven't sent ----------
  await app('/bots/b1/settings', { auto: false })
  const r4 = await slack.ask({ user: 'U0DANA', text: 'Mine is under Meadowrue' })
  await slack.ask({ user: 'U0SAM', text: `${M} Where is the plan? [answer The plan is under Meadowrue.]`, thread: r4.ts })
  const d4 = await draftOf('Where is the plan')
  const fourth = await forgetMe()
  ok(!!d4 && !/^Done/.test(fourth) && /1 answer I haven't sent yet may repeat what you said: Tester is told so, and has to look at it before it goes\./.test(fourth), 'one that had read what Dana said waits for you: Dana is told, not Done', [d4?.draft, fourth])
  for (const [phone, mode] of [[false, 'dark'], [true, 'dark'], [true, 'light'], [false, 'light']]) {
    const { b } = await browser()
    const at = `${phone ? 'phone' : 'computer'}, ${mode}`
    const name = `${phone ? '-phone' : ''}-${mode}`
    try {
      const { p, errors } = await page(b, kit.url, { window: kit.windowSecret, mode, theme: mode === 'dark' ? 'midnight' : 'sky', phone })
      await openNeeds(p)
      const card = p.locator('.ny-item', { hasText: 'Where is the plan?' })
      await card.waitFor({ timeout: 20000 })
      ok(/Dana has asked to be forgotten since, and this may repeat what they said\./.test(await card.innerText()), `in Needs You (${at}): it says so`, await card.innerText())
      await card.scrollIntoViewIfNeeded()
      if (phone || mode === 'dark') await shot(p, `bots-forget-unsent${name}`)
      else {
        const n = (await inThread(r4.ts)).length
        await card.getByRole('button', { name: 'Send', exact: true }).click()
        const no = card.locator('.ny-problem')
        await no.waitFor({ timeout: 8000 })
        ok(/^Not sent yet: Dana has asked .* Look it over, and send it again to send it\.$/.test((await no.innerText()).trim()) && (await inThread(r4.ts)).length === n, 'Send: not the first time; it says to look it over', await card.innerText())
        await shot(p, `bots-forget-unsent-sure${name}`)
        await card.getByRole('button', { name: 'Send', exact: true }).click()
        ok(!!(await until(async () => (await inThread(r4.ts)).find((x) => /under Meadowrue/.test(x.text)), 15000)), 'Send again: it goes', (await inThread(r4.ts)).map((x) => x.text))
      }
      if (phone) { const faults = await phoneFaults(p, '.ny-item'); ok(!Object.keys(faults).length, 'on a phone it fits', faults) }
      ok(!errors.length, 'no error on the page', errors)
    } finally { await b.close() }
  }
  await app('/bots/b1/settings', { auto: true })
  ok(/^Done: /.test(await forgetMe()), 'and once it\'s sent: Done')

  // ---------- Five hundred at once ----------
  // (As if so many had been noted: put in its memory while Bridge AI is stopped.)
  await kit.restart(() => {
    const at_ = path.join(D, 'bots', 'b1', 'memory.json')
    const m = JSON.parse(fs.readFileSync(at_, 'utf8'))
    const x = m.items.find((y) => /^Saltmarsh invoices/.test(y.text))
    for (let i = 0; i < 500; i++) m.items.push({ ...x, id: `m${m.next++}`, text: `Samphire fact ${i}`, state: 'proposed', doubt: ['U0DANA'], looked: undefined })
    fs.writeFileSync(at_, JSON.stringify(m))
  })
  await connected()
  const lots = (await waiting()).map((y) => y.id)
  let over = false, answered = 0, longest = 0
  const settled = app('/bots/b1/memory/settle', { act: 'delete', ids: lots, asked: ['U0DANA'] }).finally(() => { over = true })
  while (!over) { const t = Date.now(); await api(`/bots/${F}/memory`); if (!over) answered++; longest = Math.max(longest, Date.now() - t) }
  const r500 = await settled
  ok(lots.length === 500 && r500.done?.length === 500 && !(await waiting()).length && answered >= 5, 'five hundred deleted at once: Bridge AI goes on answering meanwhile', { lots: lots.length, done: r500.done?.length, answered, longest })
  ok(!(await none(['Samphire'], 15000)), 'and their words are in no file', await none(['Samphire'], 500))

  // ---------- The bot deleted, then its activity history ----------
  const s3 = await ask('U0SAM', `${M} And Buttercup? [answer Under Snapdragon.]`)
  const s4 = await ask('U0SAM', `${M} And Goldenrod? [answer By Elderflower.]`)
  ok(/Snapdragon/.test(s3.said || '') && /Elderflower/.test(s4.said || ''), 'Sam goes on asking it', [s3.said, s4.said])
  await sleep(1500)
  await app('/bots/b1', null, 'DELETE')
  // Between the two: Bridge AI restarted, one helper off its list since (it keeps the latest 80), and a
  // task with what was answered in it, as a version before kept it.
  await kit.restart(() => {
    const file = path.join(D, 'chief-helpers.json')
    const j = JSON.parse(fs.readFileSync(file, 'utf8'))
    const of = (re) => j.helpers.find((h) => h.sessionId && re.test(h.said?.text || ''))
    const old = of(/Elderflower/)
    j.helpers.splice(j.helpers.indexOf(of(/Snapdragon/)), 1)
    fs.writeFileSync(file, JSON.stringify(j))
    const tasks = path.join(D, 'front-desk', 'state', 'tasks.md')
    fs.writeFileSync(tasks, fs.readFileSync(tasks, 'utf8').replace(new RegExp(`^(- .*<!-- id:${old.task} .*)$`, 'm'), '$1\n  Outcome: By Elderflower.'))
  })
  await until(async () => (await api('/bots')).deleted?.some((y) => y.id === 'b1'), 20000)
  const all = ['Cobblestone', 'Hollyhock', 'Buttercup', 'Snapdragon', 'Goldenrod', 'Elderflower', 'Marrowbone', ...theirs]
  ok(find('Buttercup').some((y) => y.endsWith('termchat.json')) && JSON.parse(read('chief-helpers.json')).helpers.every((h) => !/Under Snapdragon/.test(h.said?.text || '')) && find('Elderflower').includes('front-desk/state/tasks.md'), 'deleted, its record and the copies of its conversations stay until you say', { Buttercup: find('Buttercup'), Elderflower: find('Elderflower') })
  if (unix) {
    const dir = path.join(D, 'front-desk', 'state')
    fs.chmodSync(dir, 0o500)
    const e = await app('/bots/b1/history', null, 'DELETE').then(() => null, (err) => err.message)
    fs.chmodSync(dir, 0o700)
    ok(/still here: Bridge AI couldn't delete every copy/.test(e || '') && !(await api('/bots')).deleted.find((y) => y.id === 'b1')?.cleared && events().some((y) => y.type === 'received'), 'a copy that can\'t be written: it says so, and the history stays to delete again', e)
  }
  // On the page, from Deleted Bots.
  const { b } = await browser()
  try {
    const p = await b.newPage({ viewport: { width: 1280, height: 900 } })
    await p.goto(kit.url)
    await openBots(p, 'bots')
    const gone = p.locator('.bh .bh-gone-one[data-bot="b1"]')
    if (!(await gone.isVisible())) await p.locator('.bh summary', { hasText: 'Deleted Bots' }).first().click()
    await gone.locator(':scope > summary').click()
    await gone.locator('button', { hasText: 'Delete its activity history…' }).click()
    const sure = gone.locator('.sb-sure')
    ok(/keep their own logs of those conversations on the computer it ran on\. Bridge AI doesn't delete those\./.test(await sure.innerText()), 'the page says what stays before you delete it', await sure.innerText())
    await sure.scrollIntoViewIfNeeded()
    await shot(p, 'bots-forget-sure')
    await sure.locator('button', { hasText: 'Delete the history' }).click()
    ok(!!(await until(async () => (await api('/bots')).deleted.find((y) => y.id === 'b1')?.cleared, 15000)), 'deleted from there')
  } finally { await b.close() }
  const left = await none(all)
  ok(!left, 'its activity history deleted: not one file of Bridge AI\'s has a word anyone said to it, or it answered', left)
  ok(find('Nightshade').length > 2 && find('Nightshade').includes('chief-helpers.json') && find('Pennywhistle').includes('chief/state/tasks.md'), 'the other bot\'s and your own stay', others.map((w) => [w, find(w).length]))
  // (What it remembers is the bot's own, not its history: it waits in Recently Deleted with the bot, as the page says.)
  ok(find('Wickerwork').length === 1 && /^\.trash\/[^/]+\/entry\.json$/.test(find('Wickerwork')[0]), 'what it remembers waits with it in Recently Deleted, and nowhere else', find('Wickerwork'))
  await kit.crash()
  await until(async () => (await api('/bots')).deleted?.some((y) => y.id === 'b1'), 20000)
  await sleep(1500)
  ok(!(await none(all)), 'nor after Bridge AI is killed and starts again', await none(all, 500))
  // Another bot deleted with its history in one go: not all of it the first time, where it can't be.
  // (From the phone's page.)
  const cache = path.join(D, 'cache')
  const c = await browser()
  try {
    const { p, errors } = await page(c.b, kit.url, { window: kit.windowSecret, mode: 'dark', theme: 'midnight', phone: true })
    await openBot(p, 'Front Desk')
    await p.locator('button', { hasText: 'Delete this bot…' }).click()
    const sure = p.locator('.sb-sure')
    await sure.locator('input[type="checkbox"]').check()
    ok(/keep their own logs of those conversations/.test(await sure.innerText()), 'a bot deleted with its history: what stays is said there too', await sure.innerText())
    await sure.scrollIntoViewIfNeeded()
    const faults = await phoneFaults(p, '.sb-sure')
    ok(!Object.keys(faults).length, 'on a phone it fits', faults)
    await shot(p, 'bots-forget-phone')
    if (unix) fs.chmodSync(cache, 0o500)
    await sure.locator('button', { hasText: 'Delete Front Desk' }).click()
    const gone = await until(async () => (await api('/bots')).deleted.find((y) => y.id === F), 15000)
    if (unix) {
      const note = p.locator('.undo-note', { hasText: 'not all of its activity history' })
      ok(gone && await note.waitFor({ timeout: 15000 }).then(() => true, () => false), 'a copy of it that can\'t be written: the bot is deleted, and it says its history isn\'t', await p.locator('.undo-note').innerText().catch(() => null))
      await shot(p, 'bots-forget-phone-note')
      fs.chmodSync(cache, 0o700)
      ok(!(await api('/bots')).deleted.find((y) => y.id === F)?.cleared, '(it\'s there to delete again)')
      await app(`/bots/${F}/history`, null, 'DELETE')
    }
    ok(!errors.length, 'no error on the page', errors)
  } finally { await c.b.close() }
  const last = await none(['Nightshade'])
  ok((await api('/bots')).deleted.find((y) => y.id === F)?.cleared && !last, 'its history gone too: none of it is left', last)
  ok(!(await api('/fleet')).agents.some((y) => y.kind === 'codex') && search('Nightshade', path.join(kit.home, '.codex')).length === 1, 'its agent\'s terminal is closed, and the agent\'s own log is as it was')

  // ---------- herdr's terminals ----------
  // herdr gives a closed terminal's number to the next agent: only what went in while it was the bot's goes.
  const file = path.join(kit.home, 'termchat.json')
  const t0 = Date.parse('2026-12-01T10:00:00Z')
  const note = (id, min, opening = false) => ({ id, text: `words ${id}`, at: new Date(t0 + min * 60000).toISOString(), in: t0 + min * 60000, ...(opening ? { opening } : {}) })
  fs.writeFileSync(file, JSON.stringify({ 'w1:p1': [note('yours', -90, true), note('bot1', -0.1, true), note('bot2', 5), note('yours2', 30, true), note('yours3', 31)], 'w1:p2': [note('other', 5, true)] }))
  const tc = makeTermChat({ file })
  const run = { pane: 'w1:p1', from: t0, to: t0 + 10 * 60000 }
  tc.forget([run])
  const ids = () => Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(file, 'utf8'))).map(([k, l]) => [k, l.map((y) => y.id).join(' ')]))
  ok(JSON.stringify(ids()) === JSON.stringify({ 'w1:p1': 'yours yours2 yours3', 'w1:p2': 'other' }), 'in herdr, what you said to an agent of yours in the same terminal, before and after, stays', ids())
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-3000))
} finally {
  await kit.stop()
  await slack.stop()
}
process.exit(done().fail ? 1 : 0)
