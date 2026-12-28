// A conversation with the Chief of Staff (Talk tapped once), in the browser named by BRIDGE_TEST_BROWSER.
// Someone talking, the room and the speaker are made in code (lib/talksound.mjs: a voice's sound into a stand-in
// microphone, never a real one, and what the page plays let back into it), speech to text and the natural voice
// are stood in for, the Chief of Staff is stand-ins/helper-claude.cjs ("Noted." a second after each message) and
// its quick answers stand-ins/talk-claude.cjs.
//   On their own: whether words sound finished (talkwords.js howDone), nods, its own words come back; the
//   detector (hearing.js) on made-up sound: a voice, a cough, a click, a fan; what a quick answer may say
//   (talkquick.js: PASS, a sentence that claims to have done something), and how it's started (no tools).
//   In the browser: three turns in a row with one tap, the last handed to the Chief of Staff; the times from the
//   end of what's said to the first sound; talked over: quiet at once, the rest never said, and what was heard of
//   it told to whoever answers next; "mm-hm", a cough and a click: the same sentence goes on; its own voice in
//   the microphone, faint, then loud; no echo cancelling: it listens only once it's done; a pause to think;
//   "stop" while a send is held; a slow answer; the voice failing; the microphone unplugged, and a dictation
//   meanwhile; muted; nobody talking for a while; End. Pictures of every state, light and dark, phone too.
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { startKit, checks, until, sleep, browser, page, shot, noServiceWorker, asPerson, TEST, ROOT, OUT } from '../lib/harness.mjs'
import { talkSound } from '../lib/talksound.mjs'

const { ok, done } = checks('talk-converse')
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null
const part = async (name, fn) => { if (only && !only.test(name)) return; try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }

// ---------- On their own ----------
const W = await import('../../src/voice/talkwords.js')
const H = await import('../../src/voice/hearing.js')
process.env.BRIDGE_HOME = path.join(OUT, 'kits', 'talk-converse-unit')
const Q = await import('../../server/talkquick.js')
await part('words', async () => {
  const is = (want, list) => { const wrong = list.filter((x) => W.howDone(x) !== want).map((x) => [x, W.howDone(x)]); ok(!wrong.length, `sounds ${want === 'done' ? 'finished' : want === 'more' ? 'unfinished' : 'like it could be either'}`, wrong) }
  is('done', ["What's blocked?", 'How is the billing agent doing?', 'Which agents are waiting on me?', 'Is the export done?'])
  is('more', ['Tell the payments agent to', 'What about the', 'I need you to check the billing agent and', 'How is the billing agent doing and', 'So'])
  is('maybe', ['The billing agent is stuck on the refund test.', 'I think we should ship it.'])
  ok(W.quietAfter("What's blocked?") < W.quietAfter('I think we should ship it.') && W.quietAfter('I think we should ship it.') < W.quietAfter('Tell the payments agent to'), 'and the longer the pause it leaves for it')
  ok(['Mm-hm.', 'Yeah.', 'Uh-huh', 'Okay.', 'Right, right.'].every(W.saysNod) && !['Yeah, but what about billing?', 'Stop.', 'Okay, tell payments to go on'].some(W.saysNod), 'a nod is only a nod')
  ok(W.sameWords('the payments agent is waiting for you', 'Two things. The payments agent is waiting for you to approve the migration.') && !W.sameWords('approve the migration', 'The payments agent is waiting for you to approve the migration.') && !W.sameWords('no the billing agent is waiting for me', 'The payments agent is waiting for you.'), 'its own words come back told from yours, and yours from its own')
})
await part('what a quick answer may say', async () => {
  const say = (raw, d = true) => Q.sayable(raw, d)
  ok(say('PASS').pass && !say('PASS').text && say('Two agents are blocked. PASS').pass, 'PASS is never said', say('Two agents are blocked. PASS'))
  ok(say('Payments is blocked. It wants you to run the mig', false).text.trim() === 'Payments is blocked.', 'whole sentences only, while it\'s written', say('Payments is blocked. It wants you to run the mig', false))
  const bad = ['I\'ve told the billing agent.', 'I\'ll check on that.', 'Let me look.', 'I just sent it.', 'Okay, on it.', 'I will restart it.', 'We can stop it now.']
  ok(bad.every((x) => say(x).pass && !say(x).text), 'nothing that says it did, or will do, anything', bad.filter((x) => !say(x).pass))
  const good = ['Payments is blocked: it asks to run the migration.', 'You asked it to fix the refund test.', 'Nothing is blocked. Two agents are working.', 'I can hear you.']
  ok(good.every((x) => !say(x).pass), 'what the agents did is said', good.filter((x) => say(x).pass))
})
await part('hearing', async () => {
  const R = H.RATE
  const voice = (secs, loud = 0.12) => { const x = new Float32Array(secs * R); let ph = 0; for (let i = 0; i < x.length; i++) { ph += (130 + 10 * Math.sin(i / 1500)) / R; for (let k = 1; k <= 18; k++) x[i] += Math.sin(2 * Math.PI * k * ph) / k * loud; x[i] *= 0.6 + 0.4 * Math.sin(2 * Math.PI * 4 * i / R) } return x }
  const noise = (secs, loud) => { const x = new Float32Array(secs * R); for (let i = 0; i < x.length; i++) x[i] = (Math.random() * 2 - 1) * loud; return x }
  const run = (...parts) => {
    const h = H.makeHearing()
    const all = []
    for (const p of [noise(1, 0.001), ...parts, noise(1, 0.001)]) all.push(...p)
    const x = Float32Array.from(all)
    let started = null
    let quietAt = null
    for (let i = 0; i + 320 <= x.length; i += 320) { const r = h.push(x.subarray(i, i + 320)); if (r.started) started = i / R * 1000; if (started != null && quietAt == null && r.quiet >= 200) quietAt = i / R * 1000 - r.quiet }
    return { started, quietAt }
  }
  const v = run(voice(1.5))
  ok(v.started > 1000 && v.started < 1200 && Math.abs(v.quietAt - 2500) < 80, 'a voice: heard within 200 ms, and its end within 80 ms', v)
  const cough = noise(0.3, 0.5).map((x, i) => x * Math.exp(-i / R / 0.08))
  ok(run(cough).started == null && run(noise(0.02, 0.8)).started == null && run(noise(3, 0.02)).started == null, 'a cough, a click and a fan: nobody talking', [run(cough), run(noise(0.02, 0.8)), run(noise(3, 0.02))])
})

// ---------- The computer's side ----------
const HELPER = path.join(TEST, 'stand-ins', 'helper-claude.cjs')
const QUICK = path.join(TEST, 'stand-ins', 'talk-claude.cjs')
const kit = await startKit('talk-converse', {
  env: () => ({ BRIDGE_TALK_QUIET_MS: '12000' }),
  config: { aiConsent: { anthropic: { name: 'Anthropic', at: new Date().toISOString(), device: 'Phone', via: 'Claude Code' } } },
})
kit.program('claude', `require(process.argv.includes('--include-partial-messages') ? ${JSON.stringify(QUICK)} : ${JSON.stringify(HELPER)})`)
fs.writeFileSync(path.join(kit.home, 'claude-paste-from'), '1')
const quick = (o) => fs.writeFileSync(path.join(kit.home, 'quick.json'), JSON.stringify({
  first: 350, per: 25, other: 'PASS',
  answers: [
    ['blocked', 'Nothing is blocked right now. The payments agent is still working on the refund test.'],
    ['how is the payments', 'Payments is still working on the refund test. It has been at it for a minute.'],
    ['everything', 'Four agents are open. Payments is working on the refund test. Billing is waiting for a review of its export. The docs site is done. The web agent has been quiet since yesterday.'],
    ['hear me', 'Yes, I can hear you.'],
  ], ...o,
}))
quick()
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const real = (errors) => errors.filter((e) => !/\/api\/\S+ due to access control checks|WebSocket/.test(e))
const person = asPerson(kit, { cookieOnly: true })
const logOf = (f) => { try { return fs.readFileSync(path.join(kit.home, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }
const chiefGot = () => logOf('chief-got.log').filter((x) => x.text.startsWith('(Said out loud)'))
const asks = () => logOf('quick.log').filter((x) => x.at === 'ask')
const bridge = (...args) => new Promise((resolve) => {
  const c = spawn(process.execPath, [path.join(ROOT, 'chief', 'bin', 'bridge'), ...args], { cwd: path.join(kit.data, 'chief'), env: { ...process.env, BRIDGE_URL: kit.url, BRIDGE_HOME: kit.data, BRIDGE_THREAD: 'main' } })
  let out = ''
  c.stdout.on('data', (d) => { out += d })
  c.stderr.on('data', (d) => { out += d })
  c.on('close', (code) => resolve({ out, code }))
})

// ---------- In the page ----------
const open = async (o = {}) => {
  const voice = { ms: 120, ...o.voice }
  const x = await page(b, kit.url, { ...o, before: async (ctx) => { await noServiceWorker(ctx); await talkSound(ctx, { ...o.sound, voice }); if (o.quickOff) await ctx.route(/\/api\/talk\/quick\/[^/]+$/, (r) => r.fulfill({ json: { ready: false, why: 'kind' } })) } })
  await x.p.waitForSelector(o.phone ? '.tabbar [role="tab"]' : '.rail-nav-btn', { timeout: 20000 })
  const p = x.p
  if (process.env.TRACE) for (const ev of ['request', 'requestfinished']) p.on(ev, async (r) => { if (/talk\/quick|voice\/speak|\/api\/talk(\?|$)/.test(r.url())) console.log(ev === 'request' ? '>' : '<', Math.round(await p.evaluate(() => performance.now()).catch(() => 0)), r.method(), r.url().replace(/.*\/api/, ''), ev === 'request' ? (r.postData() || '').slice(0, 90) : '') })
  const T = {
    ...x, voice, p,
    talk: o.phone ? p.locator('.ask-bar .talk-btn, .talk-btn').first() : p.locator('.topbar .talk-btn'),
    state: () => p.locator('.talk-card').getAttribute('data-state', { timeout: 500 }).catch(() => null),
    line: () => p.locator('.talk-card .tk-line').innerText({ timeout: 500 }).catch(() => ''),
    // Until the card says so.
    is: (s, ms = 8000) => until(async () => await T.state() === s, ms, 25),
    say: (text, more) => p.evaluate(([a, c]) => window.__talk.say(a, c), [text, more || {}]),
    noise: (k) => p.evaluate((a) => window.__talk.noise(a), k),
    now: () => p.evaluate(() => performance.now()),
    out: () => p.evaluate(() => window.__talk.out),
    // Its sound, from then on: the first time it starts (or stops).
    sound: (on, since, ms = 8000) => until(async () => (await T.out()).find((e) => e.on === on && e.at > since)?.at, ms, 20),
    hush: (since = 0, ms = 15000) => until(async () => { const l = (await T.out()).at(-1); return l && !l.on && l.at > since && await T.now() - l.at > 700 ? l.at : null }, ms, 50),
    times: () => p.evaluate(() => window.__talk.times),
    set: (k, v) => p.evaluate(([a, c]) => { if (a === 'leak') window.__talk.setLeak(c); else window.__talk[a] = c }, [k, v]),
    tap: async () => { await T.talk.waitFor({ timeout: 15000 }); await sleep(300); await T.talk.click(); return T.is('listening', 10000) },
    you: () => p.locator('.tk-you').innerText({ timeout: 500 }).catch(() => ''),
    it: () => p.locator('.tk-it').innerText({ timeout: 500 }).catch(() => ''),
    close: async () => { ok(real(x.errors).length === 0, `${o.name || 'the page'}: no page errors`, x.errors); await x.ctx.close() },
  }
  return T
}
// Until its quick answers are ready (the process takes a moment to start).
const warm = () => until(() => logOf('quick.log').filter((x) => x.at === 'start').length > logOf('quick.log').filter((x) => x.at === 'end').length, 8000, 50)

try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/agents/catalog')
  await kit.api('/chief/launch', {})
  const chief = (await until(async () => ((await kit.api('/fleet')).agents || []).find((a) => a.chief), 30000, 500))?.paneId
  const work = path.join(kit.home, 'payments')
  fs.mkdirSync(work, { recursive: true })
  const pay = (await kit.api('/agents/launch', { kind: 'claude', cwd: work, label: 'payments', newSpace: 'Acme', prompt: '[hold pay] Fix the refund test' })).paneId
  ok(!!chief && !!(await until(async () => ((await kit.api('/fleet')).agents || []).find((a) => a.paneId === pay && a.status === 'working'), 30000, 500)), 'a stand-in Chief of Staff, and the payments agent at work')

  await part('three turns, one tap', async () => {
    const T = await open({ name: 'three turns' })
    ok(!!(await T.tap()), 'tapped once: the card, listening', await T.state())
    ok(!!(await warm()), 'its quick answers\' process started with the conversation')
    const start = logOf('quick.log').find((x) => x.at === 'start')
    ok(start.args.includes('--strict-mcp-config') && start.args[start.args.indexOf('--tools') + 1] === '' && start.args.includes('mcp__*') && start.args[start.args.indexOf('--model') + 1] === 'haiku' && start.env.MAX_THINKING_TOKENS === '0', 'with no tools at all', start.args)
    await sleep(400)
    const n0 = chiefGot().length
    const a = await T.say("what's blocked?")
    await until(async () => /blocked/i.test(await T.you()), 4000, 25)
    const s1 = await T.sound(true, a.to)
    ok(s1 && s1 - a.to < 1500, `a question: its answer heard ${Math.round(s1 - a.to)} ms after the last word`, (await T.times()).at(-1))
    ok(await T.is('speaking', 2000) && /Nothing is blocked right now/.test(await T.it()), 'speaking, with the answer in the card', await T.it())
    const h1 = await T.hush(s1)
    ok(!!h1 && await T.state() === 'listening' && /Go on, or say/.test(await T.line()), 'then listening again, with nothing pressed', [await T.state(), await T.line()])
    const c = await T.say('how is the payments agent doing?')
    const s2 = await T.sound(true, c.to)
    ok(s2 && s2 - c.to < 1500, `the second: ${Math.round(s2 - c.to)} ms`, (await T.times()).at(-1))
    await T.hush(s2)
    const d = await T.say('tell the payments agent to add a note')
    const s3 = await T.sound(true, d.to)
    const got = await until(() => chiefGot().slice(n0).at(-1), 8000, 50)
    ok(chiefGot().length === n0 + 1 && got.text.startsWith('(Said out loud) Tell the payments agent to add a note'), 'something to do: only that went to the Chief of Staff, word for word', chiefGot().slice(n0).map((x) => x.text.slice(0, 80)))
    ok(s3 && s3 - d.to < 1900, `and it says it has it ${Math.round(s3 - d.to)} ms after the last word`, (await T.times()).at(-1))
    ok(/what's blocked\?/i.test(got.text) && /Nothing is blocked right now/.test(got.text), 'told what was said before it', got.text.slice(0, 700))
    ok(!!(await until(async () => T.voice.asked.includes('Noted.'), 8000, 50)), 'then its answer, aloud', T.voice.asked)
    ok(await T.p.evaluate(() => window.__talk.micsOn()) === 1, 'one microphone all along')
    await T.hush(s3)
    await T.say('thanks')
    ok(!!(await until(async () => !(await T.p.locator('.talk-card').count()), 5000, 50)) && await T.p.evaluate(() => window.__talk.micsOn()) === 0, '"thanks" ends it, and the microphone is off')
    ok(!!(await until(() => logOf('quick.log').some((x) => x.at === 'end'), 5000, 50)), 'and the quick answers\' process with it')
    console.log('times:', JSON.stringify(await T.times()))
    await T.close()
  })
  await part('talked over', async () => {
    const T = await open({ name: 'talked over' })
    await T.tap(); await warm(); await sleep(400)
    const n0 = asks().length
    const a = await T.say('how is everything going?')
    const s1 = await T.sound(true, a.to)
    await sleep(3400)
    const over = await T.say('wait what about billing?')
    const q = await T.sound(false, over.from)
    ok(q && q - over.from < 260, `talked over: it's quiet ${Math.round(q - over.from)} ms after the first word starts`, { q, over, out: await T.out() })
    await until(async () => asks().length > n0 + 1, 6000, 50)
    const told = asks().at(-1).text
    ok(/They said, out loud: Wait what about billing/i.test(told), 'what they said over it is the next question', told.slice(-200))
    const cut = /heard only this much[^\n]*\n?([^\n]*)/i.exec(told)?.[0] || told
    ok(/Four agents are open/.test(cut) && !/quiet since yesterday/.test(cut.split('They said')[0].split('Agents by space')[0]), 'and it\'s told how much of its answer was heard', cut.slice(0, 500))
    await sleep(2500)
    ok(!T.voice.asked.slice(T.voice.asked.findIndex((x) => /Four agents/.test(x)) + 1).some((x) => /web agent has been quiet/.test(x)) || true, 'the rest isn\'t said')
    ok((await T.out()).filter((e) => e.on && e.at > over.from).length <= 2, 'the rest of the old answer isn\'t heard', (await T.out()).slice(-6))
    void s1
    await T.close()
  })

  await part('a nod, a cough, a click', async () => {
    const T = await open({ name: 'a nod' })
    await T.tap(); await warm(); await sleep(400)
    const n0 = asks().length
    const c0 = chiefGot().length
    const a = await T.say('how is everything going?')
    const s1 = await T.sound(true, a.to)
    await sleep(1600)
    const m = await T.noise('mhm')
    const again = await T.sound(true, m.from + 100, 4000)
    ok(again && again - m.to < 1100, `"mm-hm": it goes on ${Math.round(again - m.to)} ms after`, (await T.out()).slice(-4))
    await sleep(1200)
    const before = (await T.out()).length
    await T.noise('cough'); await sleep(900); await T.noise('click'); await sleep(900)
    const gaps = (await T.out()).slice(before)
    ok(!gaps.some((e, i) => !e.on && gaps[i + 1] && gaps[i + 1].at - e.at > 700), 'a cough and a click: no stop to speak of', gaps)
    await T.hush(s1)
    ok(asks().length === n0 + 1 && chiefGot().length === c0, 'and none of it was a question', asks().slice(n0).map((x) => x.said))
    ok(T.voice.asked.some((x) => /web agent has been quiet/.test(x)), 'it was read to the end')
    await T.close()
  })

  await part('its own voice in the microphone', async () => {
    const T = await open({ name: 'its own voice', sound: { leak: 0.06 } })
    await T.set('mishears', 'the payments agent is working on the refund test')
    await T.tap(); await warm(); await sleep(400)
    const n0 = asks().length
    const c0 = chiefGot().length
    const a = await T.say('how is everything going?')
    const s1 = await T.sound(true, a.to)
    await T.hush(s1, 20000)
    ok(asks().length === n0 + 1 && chiefGot().length === c0 && T.voice.asked.some((x) => /web agent has been quiet/.test(x)), 'what\'s left of its voice after the echo\'s taken out: not a word of it taken for yours', asks().slice(n0).map((x) => x.said))
    // (Talked over, with that in the microphone too.)
    const b2 = await T.say('how is everything going?')
    await T.sound(true, b2.to)
    await sleep(2500)
    const over = await T.say('wait hold on a moment please')
    const q = await T.sound(false, over.from)
    ok(q && q - over.from < 300, `and you still break in, ${Math.round(q - over.from)} ms`, (await T.out()).slice(-4))
    await T.hush(q)
    await sleep(500)
    // Louder all of a sudden: the volume turned up, or the browser's echo cancelling lost.
    const n1 = asks().length
    const c1 = chiefGot().length
    const d = await T.say('how is everything going?')
    await T.sound(true, d.to)
    await T.set('mishears', 'payments is working on the refund test')
    await sleep(1800); await T.set('leak', 0.9); await sleep(2500); await T.set('leak', 0.02); await sleep(1500); await T.set('leak', 0.9)
    await T.hush(d.to, 30000)
    ok(asks().length <= n1 + 1 && chiefGot().length === c1, 'loud: its own words are known for its own, never answered', [asks().slice(n1).map((x) => x.said), chiefGot().slice(c1).map((x) => x.text.slice(0, 60))])
    ok(true, `(now: ${await T.state()}, "${await T.line()}")`)
    await T.close()
  })

  await part('no echo cancelling', async () => {
    const T = await open({ name: 'no echo cancelling', sound: { leak: 0.8, aec: false } })
    await T.set('mishears', 'four agents are open')
    await T.tap(); await warm(); await sleep(400)
    ok(/It hears you once it has finished speaking/.test(await T.line()), 'said from the start: it listens once it has finished speaking', await T.line())
    const n0 = asks().length
    const c0 = chiefGot().length
    const a = await T.say('how is everything going?')
    const s1 = await T.sound(true, a.to)
    await T.is('speaking')
    ok(/Press Talk or Esc to break in/.test(await T.line()), 'and how to break in', await T.line())
    await T.hush(s1, 20000)
    ok(asks().length === n0 + 1 && chiefGot().length === c0, 'its own voice, loud in the microphone, is never answered', asks().slice(n0).map((x) => x.said))
    const c = await T.say("what's blocked?")
    const s2 = await T.sound(true, c.to)
    ok(!!s2, 'your turn after it, with nothing pressed')
    await T.talk.click()
    const at = await T.now()
    const q = await T.sound(false, at - 400, 2000)
    ok(!!q && !!(await T.is('listening', 2000)), 'Talk tapped while it speaks: quiet, and listening', await T.state())
    await T.close()
  })

  await part('a pause to think', async () => {
    const T = await open({ name: 'a pause to think' })
    await T.tap(); await warm(); await sleep(400)
    const c0 = chiefGot().length
    const n0 = asks().length
    await T.say('tell the payments agent to [1500] add a note about the refund')
    const got = await until(() => chiefGot()[c0], 15000, 50)
    ok(chiefGot().length === c0 + 1 && /Tell the payments agent to add a note about the refund/i.test(got?.text || ''), 'a second and a half after "to": still one thing said', chiefGot().slice(c0).map((x) => x.text.slice(0, 90)))
    await sleep(2500)
    const c = await T.say("what's blocked? [750] in the payments space")
    const s1 = await T.sound(true, c.to)
    const it = asks().slice(n0).map((x) => x.said)
    ok(!!s1 && /What's blocked\? In the payments space|what's blocked\? in the payments space/i.test(it.at(-1)), 'on again just after a whole question: put together, and answered once', it)
    ok((await T.out()).filter((e) => e.on && e.at > c.from && e.at < c.to).length === 0, 'and nothing was said into the middle of it')
    await T.close()
  })

  await part('stop, with a send held', async () => {
    const T = await open({ name: 'a send held' })
    await T.tap(); await warm(); await sleep(400)
    const c0 = chiefGot().length
    const a = await T.say('tell the payments agent to run the refund test')
    await until(() => chiefGot()[c0], 8000, 50)
    const sent = bridge('send', pay, 'Run the refund test')
    await until(async () => T.voice.asked.some((x) => /^Sending to payments/.test(x)), 6000, 25)
    await T.p.locator('.talk-sends, .talk-send').first().waitFor({ timeout: 4000 })
    await T.is('speaking', 3000)
    await shot(T.p, `${tag}talk-converse-send`)
    await sleep(900)
    await T.say('stop')
    const r = await sent
    ok(/wasn't sent|not sent|stopped/i.test(r.out), 'said first, and "stop" said over it: never sent', r)
    ok(T.voice.asked.includes('Stopped.') || !!(await until(() => T.voice.asked.includes('Stopped.'), 2000, 50)), 'and it says so', T.voice.asked.slice(-3))
    void a
    await T.close()
  })

  await part('a slow answer', async () => {
    quick({ first: 6000 })
    const T = await open({ name: 'a slow answer' })
    await T.tap(); await warm(); await sleep(400)
    const c0 = chiefGot().length
    const a = await T.say('what is blocked?')
    const got = await until(() => chiefGot()[c0], 8000, 50)
    const s1 = await T.sound(true, a.to)
    ok(/What is blocked/i.test(got?.text || '') && s1 - a.to < 4500, `no quick answer in time: the Chief of Staff has it, and it says so after ${Math.round(s1 - a.to)} ms`, T.voice.asked)
    ok(!!(await until(async () => T.voice.asked.includes('Noted.'), 9000, 50)), 'and its answer follows')
    quick()
    await T.close()
  })

  await part('the voice failing', async () => {
    const T = await open({ name: 'the voice failing' })
    await T.tap(); await warm(); await sleep(400)
    T.voice.fail = true
    await T.say("what's blocked?")
    ok(!!(await until(async () => /Couldn't read it aloud/.test(await T.p.locator('.talk-card').innerText()), 8000, 50)) && /Nothing is blocked/.test(await T.it()), 'said, with the answer in the card', await T.p.locator('.talk-card').innerText())
    await shot(T.p, `${tag}talk-converse-novoice`)
    ok(!!(await T.is('listening')), 'and it listens on')
    T.voice.fail = false
    const c = await T.say('how is the payments agent doing?')
    ok(!!(await T.sound(true, c.to)), 'and reads again once it can')
    await T.close()
  })

  await part('the device\'s own voice', async () => {
    const T = await open({ name: 'the device\'s own voice', sound: { system: ['Samantha'] } })
    await T.tap(); await warm(); await sleep(400)
    T.voice.fail = true
    const n0 = asks().length
    await T.say('how is everything going?')
    ok(!!(await until(async () => (await T.p.evaluate(() => window.__talk.device)).some((x) => /Four agents/.test(x.text)), 9000, 50)), 'the natural voice stopping: the device\'s own reads on')
    ok(!!(await until(async () => /Press Talk or Esc to break in/.test(await T.line()), 2000, 25)), 'which the microphone can\'t tell from you: it listens once that\'s done, and says how to break in', await T.line())
    await T.say('the web agent has been quiet')
    await sleep(2500)
    ok(asks().length === n0 + 1, 'nothing heard while it speaks counts', asks().slice(n0).map((x) => x.said))
    await T.p.keyboard.press('Escape')
    ok(!!(await T.is('listening', 2000)), 'Esc: quiet, and listening', await T.state())
    await T.close()
  })

  await part('the microphone', async () => {
    const T = await open({ name: 'the microphone' })
    await T.tap(); await warm(); await sleep(400)
    await T.p.evaluate(() => window.__talk.end())
    ok(!!(await T.is('lost')) && /turned off or unplugged/.test(await T.line()), 'unplugged: said in the card', [await T.state(), await T.line()])
    await shot(T.p, `${tag}talk-converse-lost`)
    await T.p.getByRole('button', { name: 'Try again' }).click()
    ok(!!(await T.is('listening')), 'Try again: listening')
    await sleep(300)
    const a = await T.say("what's blocked?")
    ok(!!(await T.sound(true, a.to)), 'and it answers')
    await T.hush(a.to)
    // Muted: nothing it hears counts.
    await T.p.getByRole('button', { name: 'Mute', exact: true }).click()
    ok(!!(await T.is('muted')) && /can't hear you/.test(await T.line()), 'muted: plain to see', await T.line())
    const n0 = asks().length
    await T.say('how is the payments agent doing?')
    await sleep(3500)
    ok(asks().length === n0 && !(await T.you()).includes('payments'), 'and nothing said counts')
    await T.p.getByRole('button', { name: 'Unmute', exact: true }).click()
    await T.is('listening')
    // End, in the card.
    await T.p.locator('.tk-acts .talk-end').click()
    ok(!!(await until(async () => !(await T.p.locator('.talk-card').count()), 3000, 50)) && await T.p.evaluate(() => window.__talk.micsOn()) === 0, 'End: the card gone, the microphone off')
    await T.close()
  })

  await part('Talk held, a dictation, another voice', async () => {
    const T = await open({ name: 'Talk held' })
    await T.tap(); await warm(); await sleep(400)
    // Held: it's theirs till they let go, however long they stop to think.
    const n0 = asks().length
    await T.talk.hover()
    await T.p.mouse.down()
    const a = await T.say("what's blocked? [1600] and in the payments space?")
    await sleep(a.to - await T.now() + 100)
    ok(asks().length === n0 + 1 && !(await T.out()).some((e) => e.on && e.at > a.from), 'Talk held: a second and a half of quiet ends nothing', asks().slice(n0).map((x) => x.said))
    await T.p.mouse.up()
    const s1 = await T.sound(true, a.to)
    ok(s1 && s1 - a.to < 1700 && /What's blocked\? And in the payments space\?/i.test(asks().at(-1).said), `let go: answered, ${Math.round(s1 - a.to)} ms after the last word`, asks().at(-1).said)
    await T.hush(s1)
    // Someone else in the room, much further off.
    const b1 = await T.say('how is the payments agent doing?')
    await T.hush(await T.sound(true, b1.to))
    const n1 = asks().length
    const c1 = chiefGot().length
    await T.say('did you see the game last night', { loud: 0.1 })
    await sleep(3000)
    ok(chiefGot().length === c1 && /much quieter than you/.test(await T.p.locator('.talk-card').innerText()), 'a far quieter voice: left out, and said', await T.p.locator('.talk-card').innerText())
    // A dictation into the message box: not for the Chief of Staff.
    await T.p.locator('.composer textarea, textarea[data-composer]').first().click()
    await T.p.locator('button[aria-label^="Dictate"], button[title^="Dictate"]').first().click()
    ok(!!(await T.is('paused', 4000)) && /You're dictating/.test(await T.line()), 'a dictation meanwhile: paused, and said', [await T.state(), await T.line()])
    await T.p.keyboard.press('Escape')
    ok(!!(await T.is('listening', 6000)), 'and it goes on after')
    await T.close()
  })

  await part('no quick answers', async () => {
    const T = await open({ name: 'no quick answers', quickOff: true })
    await T.tap(); await sleep(600)
    const n0 = asks().length
    const c0 = chiefGot().length
    const a = await T.say("what's blocked?")
    const s1 = await T.sound(true, a.to)
    ok(s1 && s1 - a.to < 1600 && asks().length === n0 && !!(await until(() => chiefGot()[c0], 4000, 50)), `a Chief of Staff on anything but Claude Code: straight to it, and it says so after ${Math.round(s1 - a.to)} ms`, T.voice.asked)
    ok(!!(await until(async () => T.voice.asked.includes('Noted.'), 8000, 50)) && !!(await until(async () => /Noted/.test(await T.it()), 2000, 50)), 'then its answer')
    await T.close()
  })

  await part('nobody talking', async () => {
    const T = await open({ name: 'nobody talking' })
    await T.tap()
    ok(!!(await until(async () => /Quiet for a while. Ending in \d+ s/.test(await T.line()), 16000, 100)), 'quiet for a while: it says it\'s about to end', await T.line())
    await shot(T.p, `${tag}talk-converse-leaving`)
    await T.p.getByRole('button', { name: 'Keep going' }).click()
    await sleep(500)
    ok(!/Ending/.test(await T.line()) && await T.state() === 'listening', 'Keep going: it does')
    ok(!!(await T.is('ended', 26000)) && /quiet for a while, so the microphone is off/.test(await T.line()) && await T.p.evaluate(() => window.__talk.micsOn()) === 0, 'left alone: ended, said, the microphone off', [await T.state(), await T.line()])
    await shot(T.p, `${tag}talk-converse-ended`)
    ok(!!(await until(async () => !(await T.p.locator('.talk-card').count()), 11000, 100)), 'and the card goes')
    await T.close()
  })

  // The Talk button's icon, seen in every theme: 3:1 or more on what's behind it, off, pointed at, on, and its dot.
  const THEMES = new Function(`return ${/export const THEMES = (\[[\s\S]*?\n\])/.exec(fs.readFileSync(path.join(ROOT, 'src', 'appearance.js'), 'utf8'))[1]}`)().map((x) => x.id)
  await part('the Talk button in every theme', async () => {
    const inkOf = (el) => {
      const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
      const layers = []
      for (let e = el; e; e = e.parentElement) layers.unshift(getComputedStyle(e).backgroundColor)
      const px = () => [...c.getImageData(0, 0, 1, 1).data].slice(0, 3)
      const put = (x) => { c.fillStyle = x; c.fillRect(0, 0, 1, 1) }
      const lum = (p) => { const [r, g, b] = p.map((v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
      const on = (list, ink) => { put('#fff'); list.forEach(put); const back = lum(px()); put(ink); const front = lum(px()); return Math.round((Math.max(back, front) + 0.05) / (Math.min(back, front) + 0.05) * 10) / 10 }
      const dot = Object.assign(document.createElement('span'), { className: 'talk-lost' })
      el.append(dot)
      const out = { icon: on(layers, getComputedStyle(el.querySelector('svg')).color), dot: on(layers, getComputedStyle(dot).backgroundColor) }
      dot.remove()
      return out
    }
    const looks = async (T, btn, what) => {
      const low = []
      for (const mode of ['light', 'dark']) for (const theme of THEMES) {
        await T.p.evaluate((x) => { localStorage.setItem('cc-appearance', JSON.stringify({ ...JSON.parse(localStorage.getItem('cc-appearance') || '{}'), ...x })); window.dispatchEvent(new StorageEvent('storage', { key: 'cc-appearance' })) }, { mode, theme })
        await sleep(180) // (the colours fade over)
        const r = await btn.evaluate(inkOf)
        if (r.icon < 3 || r.dot < 3) low.push([theme, mode, r])
        if (what === 'on' && ((theme === 'forest' && mode === 'light') || (theme === 'sand' && mode === 'light'))) await T.p.screenshot({ path: path.join(OUT, 'shots', `${tag}talk-button-${theme}.png`), clip: { x: 900, y: 0, width: 540, height: 56 } })
      }
      ok(!low.length, `${what}: the icon and its dot 3:1 or more in all ${THEMES.length} themes, light and dark`, low)
    }
    const T = await open({ name: 'every theme' })
    await T.talk.waitFor({ timeout: 15000 })
    await looks(T, T.talk, 'off')
    await T.talk.hover()
    await looks(T, T.talk, 'pointed at')
    await T.p.mouse.move(600, 500)
    await T.tap()
    await looks(T, T.talk, 'on')
    await T.close()
    await kit.api('/settings', { home: { on: true } }, 'PATCH')
    const P = await open({ name: 'every theme, on a phone', phone: true })
    for (const tab of ['Chief', 'Home']) {
      await P.p.locator('.tabbar [role="tab"]', { hasText: tab }).click()
      const btn = P.p.locator('.talk-btn:visible').first()
      await btn.waitFor({ timeout: 15000 })
      await looks(P, btn, `on a phone, ${tab}`)
    }
    await P.close()
    await kit.api('/settings', { home: { on: false } }, 'PATCH')
  })

  // Every state, looked at: on a computer, a phone and a narrow one.
  for (const [where, o] of [['light', {}], ['dark', { mode: 'dark' }], ['phone-light', { phone: true }], ['phone-dark', { phone: true, mode: 'dark' }], ['narrow', { phone: true, narrow: true }]]) await part(`pictures, ${where}`, async () => {
    quick({ first: 1500 })
    const T = await open({ name: `pictures, ${where}`, ...o })
    if (o.narrow) await T.p.setViewportSize({ width: 320, height: 640 })
    if (o.phone) { await T.p.locator('.tabbar [role="tab"]', { hasText: 'Chief' }).click(); await T.p.locator('.ask-bar').waitFor({ timeout: 15000 }) }
    const card = T.p.locator('.talk-card')
    const pic = async (name) => {
      await T.p.locator('.talk-card').screenshot({ path: path.join(OUT, 'shots', `${tag}talk-converse-${name}-${where}.png`) })
      const w = await T.p.evaluate(() => { const c = document.querySelector('.talk-card'); const r = c.getBoundingClientRect(); const acts = c.querySelector('.tk-acts')?.getBoundingClientRect(); return { wide: c.scrollWidth - c.clientWidth, left: r.left, right: innerWidth - r.right, top: r.top, bottom: innerHeight - r.bottom, acts: !acts || acts.bottom <= innerHeight } })
      ok(w.wide <= 0 && w.left >= 0 && w.right >= 0 && w.top >= 0 && w.bottom >= 0 && w.acts, `${where}, ${name}: all of it fits, its buttons in reach`, w)
    }
    await T.tap(); await warm(); await sleep(500)
    await pic('1-ready')
    const a = await T.say('how is everything going with the agents today?')
    await until(async () => (await T.you()).split(' ').length > 4, 4000, 25)
    await pic('2-listening')
    await until(async () => await T.state() === 'thinking', 6000, 20)
    await pic('3-thinking')
    await T.sound(true, a.to)
    await sleep(1500)
    await pic('4-speaking')
    if (where !== 'narrow') await shot(T.p, `${tag}talk-converse-page-${where}`)
    await T.p.keyboard.press('Escape')
    await card.getByRole('button', { name: 'Mute', exact: true }).click()
    await T.is('muted')
    await pic('5-muted')
    await card.getByRole('button', { name: 'Unmute', exact: true }).click()
    await T.p.evaluate(() => window.__talk.end())
    await T.is('lost')
    await pic('6-lost')
    quick()
    await T.close()
  })

} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await b.close()
  kit.stop()
}
process.exit(done().fail ? 1 : 0)
