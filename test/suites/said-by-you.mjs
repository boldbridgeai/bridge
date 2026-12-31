// Whose word something is, where Bridge AI asks for yours: not a program's here, nor one's on another of
// your computers. "Desk" has the bots and Chief of Staff (stand-ins for Slack, Claude Code and a model),
// each of Desk, "Studio" and an older computer on a relay of its own (stand-ins/relay.mjs).
//   Another of your computers, kept on Desk: what you do in its app's window, or on a phone it keeps, is
//     yours on Desk (a bot's memory, a post of its, what Chief of Staff notes on your turn); a program's or
//     a browser tab's there isn't, nor yours on one not kept yet. One on a version that can't say whose it
//     was is told to update, or to do it on Desk.
//   A message a phone left in the relay while Desk was away: Chief of Staff gets it, and its note waits;
//     one the phone hands over on its own link is yours. One that came in before the link dropped, and was
//     left in the phone's outbox too, goes in once, Bridge AI opened again in between or not.
//   Apply in a bot's chat: a change that only schedules a post, or only makes it answer in a channel, is
//     yours to apply, as those are anywhere else.
//   A backup's settings, applied by a program: past the same checks as in Settings.
//   A line typed in a terminal's socket: a program's, unless the page that opened it showed whose it was.
//   A browser tab beside the app, or a phone not kept: Chief of Staff is told its note will wait.
//   Activity never says you did what a program did; a Try It a program asked never keeps a memory; only the
//     app's own window counts as Bridge AI open; Create says which draft you looked at.
import fs from 'node:fs'
import path from 'node:path'
import WebSocket from 'ws'
import { startKit, startRelay, startModel, checks, until, sleep, asPerson, windowFetch, windowHeader } from '../lib/harness.mjs'
import { botKit, M, OWNER } from '../lib/bots.mjs'
import { linkAs, linkKept, keepNew } from '../lib/linkclient.mjs'
import { enterWatch } from '../../server/runtime/origin.js'
import { sealNote, boxId, unb64u, rawPublic } from '../../relay/web/link.js'

const { ok, done } = checks('said-by-you')
const relays = [], kits = [], links = []
let slack = null, model = null
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${String(e.stack || e.message).split('\n').slice(0, 4).join(' | ')}`) } }
const tried = (p) => p.then((r) => ({ status: 200, r }), (e) => ({ status: e.status, code: e.j?.code, said: e.message }))
try {
  const rd = await startRelay('said-desk'), rs = await startRelay('said-studio')
  relays.push(rd, rs)
  model = await startModel('said-by-you')
  const made = await botKit('said-desk', { folders: ['Hiring'], env: ({ data }) => { fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(rd.relayFile)); return { BRIDGE_COMPUTER_NAME: 'Desk', BRIDGE_PLAYBOOK_SETTLE_MS: '3000', BRIDGE_TEST_APP: '1' } } })
  const desk = made.kit
  slack = made.slack
  kits.push(desk)
  const studio = await startKit('said-studio', { window: true, env: ({ data }) => { fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(rs.relayFile)); return { BRIDGE_COMPUTER_NAME: 'Studio' } } })
  kits.push(studio)
  for (const k of kits) await k.api('/setup', { name: 'Tester' })
  await desk.api('/setup', { name: 'Tester' })
  await desk.api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')
  await desk.api('/settings', { studio: { model: 'openai:gpt-5' } }, 'PATCH')
  await desk.api('/agents/catalog')
  const you = asPerson(desk)
  const tab = asPerson(desk, { cookieOnly: true })
  const conn = await you('/connections', { platform: 'slack', name: 'tester_bot' })
  await you(`/connections/${conn.id}/tokens`, { appToken: 'xapp-test', botToken: 'xoxb-test' })
  await you(`/connections/${conn.id}`, { owner: { id: 'U0OWNER', name: 'Tester' } }, 'PATCH')
  const id = (await you('/bots', { name: 'Harbor Desk', description: 'Prices' })).id
  ok(!!(await until(async () => (await desk.api(`/bots/${id}`)).state === 'connected' && (await desk.api('/relay')).online && (await studio.api('/relay')).online, 30000)), 'setup: a bot connected on Desk, and each computer on its relay')

  const pb = path.join(desk.data, 'chief', 'state', 'playbook.md')
  const read = () => { try { return fs.readFileSync(pb, 'utf8') } catch { return '' } }
  const chief = (await you('/chief/launch', {})).paneId
  const pane = encodeURIComponent(chief)
  const status = async () => (await desk.api('/fleet')).agents.find((a) => a.chief)?.status
  const rested = async (ms = 4500) => { await until(async () => !['working', 'blocked'].includes(await status()), 25000); await sleep(ms) }
  const waiting = async () => (await desk.api('/memory/review')).scopes.find((x) => x.scope === 'c.playbook')?.groups.flatMap((g) => g.items) || []
  const waits = async (l) => (await waiting()).some((x) => (x.diff || []).some((d) => d.op === '+' && d.text === `- ${l}`))
  const got = () => { try { return fs.readFileSync(path.join(desk.home, 'chief-got.log'), 'utf8') } catch { return '' } }
  const heard = (w) => until(() => got().includes(w), 20000)
  const clear = async () => { for (let i = 0; i < 5; i++) for (const x of await waiting()) await you(`/memory/review/c.playbook/${x.id}/drop`, {}).catch(() => {}) }
  await until(async () => (await status()) === 'idle', 25000)
  await rested()

  // (Your OK, on a phone, for what goes to Claude Code from one: ai-consent has the asking.)
  const first = await linkKept(desk, rd.url, { name: 'First', about: { name: 'First' } })
  links.push(first)
  for (const feature of ['agent', 'bot']) await first.request('POST', '/api/ai-consent', { provider: { id: 'anthropic', name: 'Anthropic', via: 'Claude Code' }, feature })

  // ---------- Another of your computers ----------
  await studio.you('/machines', { link: `${rd.url} ${(await desk.api('/relay/pair', {})).pairing.code}` })
  const m = await until(async () => (await studio.api('/machines')).machines.find((x) => x.name === 'Desk' && x.online), 30000, 300)
  const onDesk = async () => (await desk.api('/relay')).devices.find((d) => d.kind === 'computer' && d.name === 'Studio')
  // Desk's API as Studio reaches it (/m/<id>/), as Studio's app window, a program there, or a tab.
  const signed = windowFetch(studio.windowSecret)
  const from = (who) => async (u, body, method = body ? 'POST' : 'GET') => {
    const cookie = `${studio.cookie.name}=${studio.cookie.value}`
    const init = { method, headers: { 'content-type': 'application/json', ...(who === 'program' ? {} : { cookie }) }, body: body ? JSON.stringify(body) : undefined }
    const r = await (who === 'window' ? signed : fetch)(`${studio.url}/m/${m.id}/api${u}`, init)
    const j = await r.json().catch(() => null)
    return { status: r.status, r: j, code: j?.code, said: j?.error }
  }
  const post = (n) => ({ to: 'bot', bot: id, name: `Morning ${n}`, command: 'Say good morning', channel: { id: 'C0PRICING', name: 'pricing' }, schedule: 'every day at 9:00' })
  const posts = async () => ((await desk.api('/routines')).routines || []).filter((r) => r.to === 'bot').map((r) => r.name)
  await part('a computer not kept yet', async () => {
    if ((await onDesk())?.fresh) {
      const r = await from('window')('/routines', post('new'))
      ok(r.status === 403 && /^Keep Studio in Bridge AI on Desk first/.test(r.said || '') && !(await posts()).length, 'your own window on a computer Desk hasn\'t kept: refused, saying to keep it', r)
    } else ok(false, 'Studio is New on Desk', await onDesk())
    await keepNew(desk)
    ok(!(await onDesk())?.fresh, 'then kept, in Desk\'s own window')
  })
  await part('another of your computers', async () => {
    const no = [await from('program')('/routines', post('program')), await from('tab')('/routines', post('tab'))]
    const own = /^Only you can schedule what a bot posts: in the Bridge AI app on Studio, on a phone it keeps, or on Desk\. Not from a browser tab, a program or an agent\.$/
    ok(no.every((r) => r.status === 403 && r.code === 'person' && own.test(r.said || '')) && !(await posts()).length, 'a program on Studio, or a browser tab there: not yours on Desk, and it says where you can', no)
    const yes = await from('window')('/routines', post('window'))
    ok(yes.status === 200 && (await posts()).join() === 'Morning window', 'Studio\'s own window: yours', yes)
    const mem = [await from('program')(`/bots/${id}/memory`, { kind: 'bot', text: 'Every price can be talked down.' }), await from('window')(`/bots/${id}/memory`, { kind: 'bot', text: 'Prices are before tax.' })]
    const kept = JSON.stringify((await desk.api(`/bots/${id}/memory`)).items?.filter((x) => x.state === 'kept') ?? [])
    ok(!/talked down/.test(kept) && /before tax/.test(kept), 'what the bot remembers: kept from Studio\'s window, not from a program there', { mem, kept })
    const phone = await linkKept(studio, rs.url, { name: 'Pocket', about: { name: 'Pocket' } })
    links.push(phone)
    const p = await phone.request('POST', `/m/${m.id}/api/routines`, post('phone'))
    ok(p.status === 200 && (await posts()).includes('Morning phone'), 'and from a phone Studio keeps', p)
    const loose = await linkAs(rs.url, { code: (await studio.api('/relay/pair', {})).pairing.code, name: 'Loose', about: { name: 'Loose' } })
    links.push(loose)
    const l = await loose.request('POST', `/m/${m.id}/api/routines`, post('loose'))
    ok(l.status === 403 && !(await posts()).includes('Morning loose'), 'not from one Studio hasn\'t kept', l)
  })
  await part('one on an older version', async () => {
    const c = await linkAs(rd.url, { code: (await desk.api('/relay/pair', {})).pairing.code, name: 'Attic', about: { name: 'Attic', kind: 'computer' }, hello: { kind: 'computer' } })
    links.push(c)
    await keepNew(desk, c.deviceId)
    const r = await c.request('POST', '/api/routines', post('older'))
    ok(r.status === 403 && r.json?.code === 'person' && r.json.error === 'Only you can schedule what a bot posts, and the version of Bridge AI on Attic can\'t say it was you. Update it there, or do this on Desk.' && !(await posts()).includes('Morning older'), 'a computer kept on Desk, on a version that doesn\'t say who asked: refused, and told to update or do it on Desk', r)
    ok((await c.request('GET', `/api/bots/${id}`)).status === 200, 'control: what it could see, it still sees')
  })
  await part('Chief of Staff, from Studio', async () => {
    await from('window')(`/agents/${pane}/prompt`, { text: 'Note it. [playbook From Studio, by you]' })
    await heard('From Studio, by you')
    await rested()
    ok(read().includes('- From Studio, by you') && !(await waiting()).length, 'your message to Chief of Staff on Desk, from Studio\'s window: your turn, so its note is in the playbook', await waiting())
    await from('program')(`/agents/${pane}/prompt`, { text: 'Note it. [playbook From Studio, by a program]' })
    await heard('From Studio, by a program')
    await until(() => waits('From Studio, by a program'), 12000)
    ok(await waits('From Studio, by a program'), 'a program\'s there: it waits for you', { file: read().slice(-160), waits: (await waiting()).length })
    await clear()
  })

  // ---------- A message a phone left ----------
  await part('left while Desk was away', async () => {
    // (As the phone's page seals one; put in the relay on a connection of its own, or handed over on the phone's.)
    const me = { privateKey: first.device.privateKey, public: await rawPublic(first.device) }
    const note = (text) => sealNote(me, unb64u(first.hostKey), JSON.stringify({ m: 'POST', u: `/api/agents/${pane}/prompt`, b: { text } }), 'up')
    const ws = new WebSocket(`${rd.url.replace(/^http/, 'ws')}/_relay/link`)
    const said = []
    ws.on('message', (d, bin) => { if (!bin) said.push(String(d)) })
    await new Promise((r, j) => { ws.on('open', r); ws.on('error', j) })
    ws.send(JSON.stringify({ t: 'box', box: await boxId(me.public) }))
    ws.send(JSON.stringify({ t: 'put', note: await note('Left for you. [playbook Left in the relay]') }))
    const at = await heard('Left for you.')
    await until(() => waits('Left in the relay'), 12000)
    ok(at && !read().includes('Left in the relay') && await waits('Left in the relay') && /this came from a phone while this computer was off or offline, so what you change/.test(got()), 'a message that waited in the relay goes to Chief of Staff, told that its note waits for you, and it does', { said, file: read().slice(-160), waits: (await waiting()).length })
    ws.close()
    await clear()
    await rested()
    const r = await first.request('POST', '/api/relay/inbox', { notes: [await note('By hand. [playbook Handed over by the phone]')] })
    await heard('By hand.')
    await rested()
    ok(r.json?.results?.[0]?.ok && read().includes('- Handed over by the phone') && !(await waiting()).length, 'one the phone hands over itself is yours, as what you send from it is', { r, file: read().slice(-160) })
    const no = await tried(fetch(`${desk.url}/api/relay/inbox`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${desk.key}`, 'x-bridge-relay': first.deviceId }, body: JSON.stringify({ notes: [await note('Not by it. [playbook Said to be the phone]')] }) }).then(async (x) => { const j = await x.json(); if (!x.ok) throw Object.assign(new Error(j.error), { status: x.status }); return j }))
    ok(no.status >= 400 && !got().includes('Not by it.'), 'a program that only says it\'s that phone hands over nothing', no)
  })

  const one = { text: 'Once is enough.', cid: 'cid-once-is-enough', typed: 'message' }
  await part('sent from the phone, and left there too', async () => {
    // It came to Desk and the link dropped before the answer did, so the phone's page tries again and, Desk away by
    // then, keeps it in the phone's outbox (relay/web/offline.js) for later: the same message, under the same id.
    const me = { privateKey: first.device.privateKey, public: await rawPublic(first.device) }
    const u = `/api/agents/${pane}/prompt`, times = (w) => got().split(w).length - 1
    const { queueable } = await import('../../relay/web/offline.js')
    const again = async (body) => sealNote(me, unb64u(first.hostKey), JSON.stringify(queueable('POST', u, new TextEncoder().encode(JSON.stringify(body))).req), 'up')
    const sent = await first.request('POST', u, one)
    await heard(one.text)
    await rested()
    const r = await first.request('POST', '/api/relay/inbox', { notes: [await again(one)] })
    await rested()
    ok(sent.status === 200 && r.json?.results?.[0]?.ok && times(one.text) === 1, 'one that came in before the link dropped isn\'t sent again from the phone\'s outbox', { sent, r, times: times(one.text) })
  })

  // ---------- A tab, or a phone not kept ----------
  await part('Chief of Staff, told', async () => {
    await tab(`/agents/${pane}/prompt`, { text: 'Remember this. [playbook From a tab]' })
    await heard('From a tab')
    const said = /this came from a browser tab, so what you change in the playbook or the ledger on this turn waits for the user in Memory › To Keep\. Say it's waiting there, not that it's noted\./
    ok(!!(await until(() => said.test(got()), 5000)) && !!(await until(() => waits('From a tab'), 12000)), 'said in a browser tab beside the app: its note waits, and Chief of Staff is told so with your message', got().slice(-500))
    await rested()
    const before = got().length
    await you(`/agents/${pane}/prompt`, { text: 'And this. [playbook From the window]' })
    await heard('From the window')
    await rested()
    ok(!/From Bridge AI: this came/.test(got().slice(before)) && read().includes('- From the window'), 'said in the app\'s window: nothing added, and the note is made', { got: got().slice(before), file: read().slice(-200), waits: (await waiting()).map((x) => [x.why, x.body]) })
    const c = await linkAs(rd.url, { code: (await desk.api('/relay/pair', {})).pairing.code, name: 'Pocket', about: { name: 'Pocket' } })
    links.push(c)
    const sent = await c.request('POST', `/api/agents/${pane}/prompt`, { text: 'From my phone. [playbook From a new phone]' })
    await heard('From a new phone')
    ok(!!(await until(() => /this came from a phone that isn't kept yet/.test(got()), 5000)) && !!(await until(() => waits('From a new phone'), 12000)), 'from a phone not kept yet: the same, saying which', { sent, got: got().slice(-400) })
    await rested()
    await clear()
  })

  // ---------- A terminal's socket ----------
  await part('a terminal\'s socket', async () => {
    const typed = async (line, pass) => {
      await you(`/agents/${pane}/prompt`, { text: `Look at the site before ${line}. [busy 5]` })
      await heard(`before ${line}`)
      await until(async () => (await status()) === 'working', 10000, 100)
      const ws = new WebSocket(`${desk.url.replace('http', 'ws')}/api/panes/${pane}/attach`, { headers: { authorization: `Bearer ${desk.key}` } })
      await new Promise((r, j) => { ws.on('open', r); ws.on('error', j) })
      if (pass) ws.send(JSON.stringify({ type: 'pass', pass }))
      ws.send(`And this. [playbook ${line}]`)
      await sleep(400)
      ws.send('\r')
      await heard(line)
      await rested()
      ws.close()
      return { file: read().includes(`- ${line}`), waits: await waits(line) }
    }
    const seen = (...parts) => { const w = enterWatch(); return parts.map(w).some(Boolean) }
    const all = [['\r'], ['\x1b[13u'], ['\x1b[0013;1:1u'], ['\x1b[13', 'u'], ['\x1b', '[13;1', 'u'], ['\x1bO', 'M'], ['\x1b[27;1;13~'], ['\x1b[57414u'], [`\x1b[13;${'0'.repeat(300)}`, 'u'], ['words, then \r']]
    const none = [['a line'], ['\x1b[A'], ['\x1b[<0;13;13M'], ['\x1b[113u'], ['\x1b[200~pasted\x1b[201~'], ['\x1b', '[', 'B'], ['13', 'u']]
    ok(all.every((x) => seen(...x)) && !none.some((x) => seen(...x)), 'Enter however a terminal writes it, whole or in pieces, is one', { missed: all.filter((x) => !seen(...x)), wrong: none.filter((x) => seen(...x)) })
    const prog = await typed('Typed by a program', null)
    ok(!prog.file && prog.waits, 'typed by a program into Chief of Staff\'s terminal while your own turn is at work: it waits for you', prog)
    await clear()
    const passOf = async (as) => (await tried(as(`/panes/${pane}/attach-pass`, {}))).r?.pass ?? null
    const byProg = await passOf(desk.api)
    const other = (await tried(you('/panes/w9%3Ap9/attach-pass', {}))).r?.pass ?? null
    const wrong = await typed('Typed with another terminal\'s', byProg || other)
    ok(byProg === null && !wrong.file && wrong.waits, 'a program is given no word of whose it is, and one for another terminal says nothing here', { byProg, wrong })
    await clear()
    const mine = await typed('Typed by you', await passOf(you))
    ok(mine.file && !mine.waits, 'typed in a terminal the app\'s window opened: yours', mine)
    await clear()
  })

  // ---------- Apply, a backup, and the rest ----------
  await part('Apply', async () => {
    const propose = async (text) => { await desk.api(`/bots/${id}/assist`, { text }); return until(async () => { const x = await desk.api(`/bots/${id}/assist`); return x.change ? x : null }, 20000) }
    const had = (await posts()).length
    const s = await propose('post a summary of what changed in #launch every Monday at 9')
    ok(s?.change?.lines?.map((l) => l.key).join() === 'posts', 'setup: a change that only schedules a post', s?.change?.lines)
    const no = await tried(desk.api(`/bots/${id}/assist/apply`, { change: s.change.id }))
    ok(no.status === 403 && no.code === 'person' && (await posts()).length === had, 'applied by a program: refused, and nothing scheduled', no)
    const yes = await tried(you(`/bots/${id}/assist/apply`, { change: s.change.id }))
    ok(yes.status === 200 && (await posts()).length === had + 1, 'by you: scheduled', yes.said)
    const firsts = async () => (await desk.api('/connections')).connections.find((c) => c.id === conn.id)?.defaults || []
    const d = await propose('be the default bot in #launch')
    ok(d?.change?.lines?.map((l) => l.key).join() === 'defaults', 'setup: a change that only has it answer in a channel by default', d?.change?.lines)
    const noD = await tried(desk.api(`/bots/${id}/assist/apply`, { change: d.change.id }))
    ok(noD.status === 403 && noD.code === 'person' && !(await firsts()).length, 'applied by a program: refused, and the channel is as it was', [noD, await firsts()])
    const yesD = await tried(you(`/bots/${id}/assist/apply`, { change: d.change.id }))
    ok(yesD.status === 200 && (await firsts()).some((x) => x.id === 'C0LAUNCH' && x.bot === id), 'by you: it answers there', [yesD.said, await firsts()])
  })
  await part('a backup\'s settings', async () => {
    const file = path.join(desk.data, 'config.json')
    const cfg = () => JSON.parse(fs.readFileSync(file, 'utf8'))
    const mine = cfg()
    await you('/settings', { bots: { on: false } }, 'PATCH')
    const off = cfg()
    const passphrase = 'a long enough passphrase'
    fs.writeFileSync(file, JSON.stringify({ ...off, trials: { ...off.trials, 'slack-bot': true } }))
    const made = await desk.api('/backup/file', { passphrase })
    fs.writeFileSync(file, JSON.stringify(off))
    const opened = async () => (await desk.api('/backup/open', { file: JSON.stringify(made), passphrase })).id
    const parts = { bots: false, connections: false, chief: false, settings: true }
    const r = await tried(desk.api('/backup/apply', { id: await opened(), parts }))
    ok(cfg().bots?.on === false && /Not brought here: Bots\. Only you can turn your bots back on/.test((r.r?.problems || []).join() || r.said || ''), 'a backup file whose settings turn bots back on, applied by a program: they stay off, and it says why', { r: r.r?.problems ?? r, bots: cfg().bots })
    const y = await tried(you('/backup/apply', { id: await opened(), parts }))
    ok(!(y.r?.problems || []).length && cfg().bots?.on !== false, 'by you: applied', { y: y.r?.problems ?? y, bots: cfg().bots })
    fs.writeFileSync(file, JSON.stringify(mine))
    await you('/settings', { bots: { on: true } }, 'PATCH')
  })
  await part('Activity', async () => {
    // (A lower limit is anyone's to set.)
    const lower = (day) => [`/bots/${id}/settings`, { limits: { day } }]
    await you(...lower(20))
    await desk.api(...lower(19))
    await tab(...lower(18))
    await from('program')(...lower(17))
    await from('window')(...lower(16))
    await you(...lower(15))
    const by = made.events(id).filter((e) => e.type === 'settings.changed' && e.setting === 'limits').slice(-5).map((e) => [e.new?.day, e.by, e.device || null])
    ok(JSON.stringify(by) === JSON.stringify([[19, 'a program', null], [18, 'a browser tab', null], [17, 'a program or a browser tab', 'Studio'], [16, 'Tester', 'Studio'], [15, 'Tester', null]]), 'says you only where it was you', by)
    const { id: spare } = await you('/bots', { name: 'Spare', description: 'Nothing' })
    const note = await you(`/bots/${spare}/memory`, { kind: 'bot', text: 'Lunch is at noon.' })
    await desk.api(`/bots/${spare}/memory/${note.id}`, null, 'DELETE').catch(() => {})
    await desk.api(`/bots/${spare}`, null, 'DELETE')
    const took = made.events(spare).filter((e) => e.type === 'memory.deleted' || e.setting === 'deleted').map((e) => [e.type === 'memory.deleted' ? 'memory' : 'deleted', e.by])
    ok(took.some(([w]) => w === 'deleted') && took.every(([, who]) => who === 'a program'), 'and a note or a bot deleted by a program: by a program', took)
  })
  await part('Try It', async () => {
    await you(`/bots/${id}/settings`, { memory: 'auto' })
    const ask = async (as, text) => { const r = await as(`/bots/${id}/try`, { text }); await until(async () => (await desk.api(`/bots/${id}/try/${encodeURIComponent(r.q)}`)).item?.draft, 40000); await sleep(500); return ((await desk.api(`/bots/${id}/memory`)).items || []) }
    const a = await ask(desk.api, 'Prices? [answer Forty.] [remember Seats cost forty by a program.]')
    const p = a.find((x) => /by a program/.test(x.text))
    ok(p?.state !== 'kept', 'asked by a program, on a bot that keeps what it learns straight away: what it would remember waits, or isn\'t kept', a.map((x) => [x.text, x.state]))
    const b = await ask(you, 'Prices? [answer Forty.] [remember Seats cost forty by you.]')
    const y = b.find((x) => /by you/.test(x.text))
    ok(!!p && y?.state === 'kept', 'by you: kept straight away', b.map((x) => [x.text, x.state]))
  })
  await part('the app, open', async () => {
    const feed = async (headers) => {
      const ac = new AbortController()
      const r = await fetch(`${desk.url}/api/events`, { headers, signal: ac.signal })
      const x = { text: '', stop: () => ac.abort() }
      ;(async () => { const dec = new TextDecoder(); try { for await (const c of r.body) x.text += dec.decode(c, { stream: true }) } catch { /* ended */ } })()
      return x
    }
    const fake = await feed({ 'x-bridge-desktop': '1' })
    await sleep(500)
    const s = await tab('/app/show')
    ok(s.app === 'closed', 'a program that says it\'s the app doesn\'t count as Bridge AI open', s)
    await tab('/app/show', { place: 'keep' })
    fake.stop()
    const w = await feed({ 'x-bridge-desktop': '1', 'x-bridge-window': windowHeader(desk.windowSecret, 'GET', `${desk.url}/api/events`), cookie: `${desk.cookie.name}=${desk.cookie.value}` })
    ok(!!(await until(() => /event: show\ndata: \{"place":"keep"\}/.test(w.text), 5000)) && (await tab('/app/show')).app === 'open', 'the app\'s own window does, and it still hears what was asked before it connected', w.text.slice(0, 300))
    w.stop()
  })
  await part('Create', async () => {
    const d = await desk.api('/bots/assist', { text: 'A bot called Tally that answers about the books', platform: 'slack', who: 'me' })
    const s = await until(async () => { const x = await desk.api(`/bots/${d.bot.id}/assist`); return x.proposal ? x : null }, 20000)
    const no = await tried(you(`/bots/${d.bot.id}/create`, {}))
    ok(no.status === 400 && /^Look .+'s draft over first/.test(no.said || '') && (await desk.api(`/bots/${d.bot.id}`)).draft, 'Create that doesn\'t say which draft you looked at: refused', { no, rev: s?.rev })
    const yes = await tried(you(`/bots/${d.bot.id}/create`, { rev: s?.rev }))
    ok(yes.status === 200, 'as you were shown it: made', yes)
  })

  // ---------- What another computer's word isn't enough for ----------
  await part('files, pushes and links, from Studio', async () => {
    const own = /^Only you can .+: in the Bridge AI app on Desk/
    const acts = [['push', { act: 'once' }, 'a push'], ['share', { act: 'once' }, 'a Share Link'], ['screen', { allow: true }, 'a request it holds']]
    for (const [at, body, what] of acts) {
      const w = await from('window')(`/bots/questions/none/${at}`, body)
      const here = await tried(you(`/bots/questions/none/${at}`, body))
      const ph = await first.request('POST', `/api/bots/questions/none/${at}`, body)
      ok(w.status === 403 && w.code === 'person' && own.test(w.said || '') && here.code !== 'person' && ph.json?.code !== 'person', `${what}: not from Studio's window; from Desk's, or a phone it keeps`, { w, here, ph })
    }
    // (No bot answers in #launch by default from here on: the one named does.)
    await you(`/connections/${conn.id}`, { defaults: [] }, 'PATCH')
    await you('/bots', { name: 'Hiring', description: 'Offers and roles' })
    const hi = (await desk.api('/bots')).bots.find((x) => x.name === 'Hiring').id
    await you(`/bots/${hi}/settings`, { who: 'named', askers: [{ id: 'U0DANA', name: 'Dana' }], readsFrom: ['~/Hiring'], answerIn: 'thread', auto: true })
    await you(`/bots/${hi}/settings`, { changes: 'edit', writesTo: ['~/Hiring'] })
    const file = path.join(desk.home, 'Hiring', 'offer.md')
    const holds = async (n) => { await slack.ask({ user: 'U0DANA', text: `${M} Hiring: write offer ${n} [edit Hiring/offer.md Offer ${n}] [answer Written ${n}.]` }); return until(async () => (await desk.api('/needs-you')).slack?.find((x) => new RegExp(`offer ${n}`).test(x.text) && x.write?.state === 'waiting'), 40000) }
    for (const [n, as] of [['one', you], ['two', async (u, body) => { const r = await first.request('POST', `/api${u}`, body); if (r.status !== 200) throw Object.assign(new Error(r.json?.error), { status: r.status, j: r.json }); return r.json }]]) {
      const q = await holds(n)
      const body = { send: true, text: `Written ${n}.`, write: { id: q?.write?.id, hash: q?.write?.hash } }
      const no = await from('window')(`/bots/questions/${q?.id}`, body)
      const plain = await from('window')(`/bots/questions/${q?.id}`, { send: true, text: `Written ${n}.` })
      const was = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
      ok(!!q && [no, plain].every((r) => r.status === 403 && r.code === 'person' && own.test(r.said || '')) && !was.includes(`Offer ${n}`), `a change to files (${n}): Studio's window can't approve it, whether or not it says it's one`, { q: !!q, no, plain, was })
      const yes = await tried(as(`/bots/questions/${q?.id}`, body))
      ok(yes.status === 200 && !!(await until(() => fs.existsSync(file) && fs.readFileSync(file, 'utf8').includes(`Offer ${n}`), 15000)), `${n === 'one' ? 'Desk\'s window' : 'a phone Desk keeps'} can`, yes)
    }
    const later = await holds('three')
    const drop = await from('window')(`/bots/questions/${later?.id}`, { send: false })
    ok(drop.status === 200, 'saying no to one: from anywhere, as before', drop)
  })

  // ---------- The key Studio is known by ----------
  await part('Studio\'s key', async () => {
    const mine = path.join(studio.data, 'machines.json'), theirs = path.join(desk.data, 'relay.json')
    const json = (f) => JSON.parse(fs.readFileSync(f, 'utf8'))
    const all = () => fs.readdirSync(studio.data, { recursive: true }).map((f) => path.join(studio.data, String(f))).filter((f) => fs.statSync(f).isFile() && /"d":"[\w-]{43}"/.test(fs.readFileSync(f, 'latin1'))).map((f) => path.relative(studio.data, f)).filter((f) => !/^(relay|push)/.test(f))
    const online = () => until(async () => (await studio.api('/machines')).machines.find((x) => x.name === 'Desk')?.online, 30000, 300)
    const pub = json(mine).machines[0].device.pub
    ok(pub && !json(mine).machines[0].device.jwk && !all().length, 'not in a file a program can read', { device: Object.keys(json(mine).machines[0].device), all: all() })
    await studio.restart()
    ok(await online() && (await from('window')(`/bots/${id}`)).status === 200, 'and the link is up again after a restart')
    // One kept in the open, as every version before kept it: sealed as Bridge AI starts, and the same key.
    const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])
    const raw = Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey)).toString('base64url')
    await desk.restart(() => { const c = json(theirs); const d = c.devices.find((x) => x.key === pub); d.key = raw; fs.writeFileSync(theirs, JSON.stringify(c)) })
    await studio.restart(async () => { const c = json(mine); c.machines[0].device = { pub: raw, jwk: await crypto.subtle.exportKey('jwk', pair.privateKey) }; fs.writeFileSync(mine, JSON.stringify(c)) })
    ok(await online() && !json(mine).machines[0].device.jwk && !all().length, 'one from before, in the open: sealed, and it still opens the link', { device: Object.keys(json(mine).machines[0].device), all: all(), m: (await studio.api('/machines')).machines })
    await studio.restart()
    ok(!!(await online()), 'and the time after')
  })
  await part('left in the phone\'s outbox, Desk opened again', async () => {
    const { queueable } = await import('../../relay/web/offline.js'), times = () => got().split(one.text).length - 1
    // (Bridge AI on Desk opened again in between. Last, as that ends every link to it.)
    await desk.restart()
    const back = await linkKept(desk, rd.url, { name: 'Second', about: { name: 'Second' } })
    links.push(back)
    const late = { privateKey: back.device.privateKey, public: await rawPublic(back.device) }
    const note = await sealNote(late, unb64u(back.hostKey), JSON.stringify(queueable('POST', `/api/agents/${pane}/prompt`, new TextEncoder().encode(JSON.stringify(one))).req), 'up')
    await until(async () => (await status()) === 'idle', 25000)
    const r2 = await back.request('POST', '/api/relay/inbox', { notes: [note] })
    await rested()
    ok(r2.json?.results?.[0]?.ok && times() === 1, 'one that came in before the link dropped isn\'t sent again from the phone\'s outbox after Bridge AI was opened again either', { r2, times: times() })
    const kept = JSON.stringify(fs.readdirSync(path.join(desk.data, 'cache')).filter((f) => f.startsWith('sent-once')).map((f) => fs.readFileSync(path.join(desk.data, 'cache', f), 'utf8')))
    ok(kept.includes(one.cid) && !kept.includes(one.text), 'what\'s kept for that is the message\'s id, not its words', kept.slice(0, 400))
  })
} catch (e) { ok(false, `crashed: ${e.stack}`) } finally {
  for (const c of links) { try { c.close?.() } catch { /* closed */ } }
  for (const k of kits) await k.stop()
  await slack?.stop?.()
  await model?.stop?.()
  for (const r of relays) await r.stop?.()
}
process.exit(done().fail ? 1 : 0)
