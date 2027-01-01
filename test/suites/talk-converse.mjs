// A conversation with the Chief of Staff (Talk tapped once), in the browser named by BRIDGE_TEST_BROWSER.
// Someone talking, the room and the speaker are made in code (lib/talksound.mjs: a voice's sound into a stand-in
// microphone, never a real one, and what the page plays let back into it), speech to text and the natural voice
// are stood in for, the Chief of Staff is stand-ins/helper-claude.cjs ("Noted." a second after each message) and
// its quick answers stand-ins/talk-claude.cjs.
//   On their own: whether words sound finished (words.js howDone), nods, its own words come back; the
//   detector (hearing.js) on made-up sound: a voice, a cough, a click, a fan; what a quick answer may say
//   (talkquick.js: PASS, a sentence that claims to have done something), and how it's started (no tools).
//   In the browser: three turns in a row with one tap, the last handed to the Chief of Staff; the times from the
//   end of what's said to the first sound; talked over: quiet at once, the rest never said, and what was heard of
//   it told to whoever answers next; "mm-hm", a cough and a click: the same sentence goes on; its own voice in
//   the microphone, faint, then loud; no echo cancelling: it listens only once it's done; a pause to think;
//   "stop" while a send is held; a slow answer; the voice failing; the microphone unplugged, and a dictation
//   meanwhile; muted; nobody talking for a while; End. Pictures of every state, light and dark, phone too.
//   One listener at a time: a dictation in the window over other apps, Talk held on a phone, a meeting in another
//   window, a second conversation; the Talk key from another app, with Talk's card there and without; "Still
//   talking?"; an answer that fails, and the next one read; the connection dropped, for a moment and for long.
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { startKit, checks, until, sleep, browser, page, shot, noServiceWorker, asPerson, TEST, ROOT, OUT } from '../lib/harness.mjs'
import { talkSound, talkStandIn } from '../lib/talksound.mjs'
import { makeRoad } from '../lib/road.mjs'

const { ok, done } = checks('talk-converse')
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null
const part = async (name, fn) => { if (only && !only.test(name)) return; try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } finally { if (kitted) onCall() } }
let kitted = false // (set once there's a server to be told of calls)

// ---------- On their own ----------
const W = await import('../../shared/talk/words.js')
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
  const yes = ['Yes.', 'The weather tomorrow is mostly dry. Yes, still here', 'Yes, still here', 'I\'m still talking', 'Ja, noch da', 'Sí, sigo aquí', 'Oui, toujours', 'はい', '是的', '还在']
  ok(yes.every(W.saysYes) && !['And then she said that the train was late', 'The weather tomorrow is mostly dry', 'He said yes to the offer', 'Yesterday was better', 'No'].some(W.saysYes), 'a yes to "Still talking?", in the languages it hears', yes.filter((x) => !W.saysYes(x)))
  // Something for the Chief of Staff, and going on from it.
  ok(W.handAfter('Restart the web agent.') > W.quietAfter('Restart the web agent.') + 300 && W.handAfter("What's blocked?") === W.quietAfter("What's blocked?"), 'what may only be the first half waits a moment more before the Chief of Staff has it; a whole question doesn\'t')
  const on = [['Restart the web agent.', 'And clear its cache first.'], ['Restart the web agent.', 'Clear its cache first.'], ['The refund test keeps failing.', 'What went wrong?'], ['Tell the payments agent to', 'run the tests?'], ['Restart the web agent.', 'Okay?'], ['Restart the web agent.', 'Please.']]
  ok(W.handAfter('Okay.') > 2000 && W.handAfter('Yes.', true) === W.quietAfter('Yes.'), '"okay" by itself waits for more; not as the answer to a question')
  const nos = ['No.', 'Stop.', 'Cancel.', 'No, wait.', 'Never mind.', 'Stop, please.', 'Please stop.', 'No, thanks.', 'No, thank you.', 'Cancel that, please.', 'Okay, stop.', 'Hold on.', "Don't.", 'Stop right there.', 'Nein, danke.', 'No, gracias.', 'Non merci.']
  ok(nos.every(W.justNo) && !nos.some((x) => W.goesWith('Restart the web agent.', x)), 'a stop, a no or a cancel by itself, with "please" or "thanks" beside it too, stops what was just asked', nos.filter((x) => !W.justNo(x)))
  const kind = ['Okay.', 'Thanks.', 'Please.', 'Thank you.', 'No, the billing agent']
  ok(!kind.some(W.justNo), '"thanks", "okay" and "please" by themselves stop nothing', kind.filter(W.justNo))
  const not = [['Restart the web agent.', 'What\'s blocked?'], ['Restart the web agent.', 'Stop.'], ['Restart the web agent.', 'No.']]
  ok(on.every((x) => W.goesWith(...x)) && !not.some((x) => W.goesWith(...x)) && !W.goesWith('The refund test keeps failing.', "What's blocked?", true), 'what\'s said just after goes on from it; a stop doesn\'t, nor a whole question after something to do', [on.filter((x) => !W.goesWith(...x)), not.filter((x) => W.goesWith(...x))])
  const READ = 'Two things. The payments agent is waiting for you to approve the migration.'
  ok(['approve the migration', 'payments agent is waiting', 'the pay', 'the payments agents is waiting for you to prove the migration'].every((x) => W.sameWords(x, READ)) && !['approve the refund for billing', 'no the billing agent is waiting for me', 'wait what about billing', 'stop'].some((x) => W.sameWords(x, READ)), 'its own words are known, a few of them cut short too, and yours aren\'t', ['approve the migration', 'payments agent is waiting', 'the pay', 'the payments agents is waiting for you to prove the migration', 'approve the refund for billing', 'no the billing agent is waiting for me', 'wait what about billing', 'stop'].map((x) => W.sameWords(x, READ)))
})
await part('a no over its own words', async () => {
  const READ = 'Sending to payments: Run the refund test on staging.'
  ok(['Not staging', 'Not staging, production.', 'Not payments'].every(W.saysNo) && !['Why not?', 'Whether or not it passes, go on'].some(W.saysNo) && !W.onlyNo('Not staging', 'payments'), '"Not staging" is a no, and the rest of it goes on; "why not?" isn\'t')
  const theirs = ['Not staging', "Don't run the refund test on staging", 'Do not run the refund test', 'run the refund test, no', 'stop', 'Not on staging, no', 'No, run the refund test', 'wait, the refund test on staging', 'cancel the refund test on staging']
  ok(theirs.every((x) => W.noOfTheirs(x, READ)), 'a no it didn\'t read is yours, whatever else matches', theirs.filter((x) => !W.noOfTheirs(x, READ)))
  const NOS = "Sending to payments: Don't touch staging, no ui, do not deploy, then run the refund test."
  const its = ["Don't touch staging", 'no ui', 'touch staging no ui do not deploy', 'Run the refund test', 'do not dep']
  ok(!its.some((x) => W.noOfTheirs(x, NOS)) && !W.noOfTheirs('run the refund test on staging', READ), 'one it did read, come back, isn\'t', its.filter((x) => W.noOfTheirs(x, NOS)))
  ok(["No, touch staging", "don't run the refund test", 'touch staging, no', 'do not touch staging'].every((x) => W.noOfTheirs(x, NOS)), 'nor does the same word somewhere else in it make yours its own', ["No, touch staging", "don't run the refund test", 'touch staging, no', 'do not touch staging'].filter((x) => !W.noOfTheirs(x, NOS)))
  ok(W.noOfTheirs('不要运行退款测试', '发送给支付：运行退款测试') && !W.noOfTheirs('不要碰', '发送给支付：不要碰测试环境'), 'where words have no spaces between them too')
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
  // The first words, said softly, or under what's being read: not yet a voice loud enough to start it.
  const from = (parts, { gate = 0, before = null } = {}) => {
    const h = H.makeHearing()
    const x = Float32Array.from(parts.flatMap((p) => [...p]))
    for (let i = 0; i + 320 <= x.length; i += 320) { const t = i / R; before?.(h, t); const r = h.push(x.subarray(i, i + 320), { gate }); if (r.started) return (h.at() - h.soFar().length) / R }
    return null
  }
  const room = noise(1, 0.001)
  const soft = [room, voice(1.2, 0.0035), noise(0.15, 0.001), voice(1, 0.02)]
  const f1 = from(soft)
  ok(f1 != null && f1 >= 0.4 && f1 <= 1, 'the first words said softly: kept from the first of them, not from where they got louder', f1)
  const f2 = from([room, noise(0.02, 0.6), noise(2, 0.001), voice(1)])
  ok(f2 > 2.4 && f2 <= 3.02, 'a click two seconds before isn\'t the start of what\'s said', f2)
  const f3 = from([room, voice(0.5, 0.017), voice(1)], { gate: 0.05 })
  ok(f3 != null && f3 <= 1.02, 'over an answer, the first word under how loud the voice has to be: kept', f3)
  const f4 = from([room, voice(1.5, 0.01), voice(1)], { gate: 0.05 })
  ok(f4 > 1.9, 'what the microphone has left of the answer itself: not a part of it', f4)
  const f5 = from(soft, { before: (() => { let was = false; return (h, t) => { if (t >= 1.8 && !was) { was = true; h.reset() } } })() })
  ok(f5 >= 1.78, 'nor anything from before it was listening', f5)
  {
    const h = H.makeHearing()
    const x = Float32Array.from([...room, ...voice(1)])
    let first = null
    let start = null
    for (let i = 0; i + 320 <= x.length && start == null; i += 320) { if (h.push(x.subarray(i, i + 320)).started) start = i / R * 1000; if (first == null && h.stirs()) first = i / R * 1000 }
    ok(first != null && first - 1000 <= 70 && start - first >= 40, 'the first of a word is known of before it\'s sure to be a voice', [first, start])
  }
  ok(run(cough).started == null && run(noise(0.02, 0.8)).started == null && run(noise(3, 0.02)).started == null, 'a cough, a click and a fan: nobody talking', [run(cough), run(noise(0.02, 0.8)), run(noise(3, 0.02))])
})

// One turn, to the computer and answered in one exchange (server/talkturn.js), and picked up again after a drop.
const X = await import('../../server/talkturn.js')
await part('one exchange a turn', async () => {
  const heard = []
  const asked = []
  const dropped = []
  const made = []
  const texts = new Map() // answer id -> { text, done }
  const turns = X.makeTurns({
    hear: async (sound) => { heard.push(sound.length); await sleep(20); return { text: "What's blocked?", raw: 'whats blocked' } },
    say: async (text) => { made.push(text); await sleep(20); return Buffer.from(`sound of ${text}`) },
    live: async (id, sound) => `${sound.length} more`,
    quick: {
      drop: (id) => dropped.push(id),
      answer: async (id, { seen, waitMs }) => { const t0 = Date.now(); for (;;) { const x = texts.get(id) || { text: '', done: false }; if (x.done || x.text.length > seen || Date.now() - t0 > waitMs) return { text: x.text, done: x.done, pass: false }; await sleep(5) } },
    },
  })
  const ask = async (text) => { asked.push(text); return `a${asked.length}` }
  const tone = (from, n) => Int16Array.from({ length: n }, (_, i) => (from + i) % 30000)
  const read = (b) => { const j = b.readUInt32LE(0); return { ...JSON.parse(b.toString('utf8', 8, 8 + j) || '{}'), sound: b.toString('utf8', 8 + j) } }
  const all = async (l, seen = 0, most = 99) => { const out = []; for await (const x of turns.rest(l, seen)) { if (x) out.push(read(x)); if (out.length >= most) break } return out }
  const take = (id, head, sound = new Int16Array(0)) => turns.take('conv-test', id, head, sound, { ask })

  const p1 = await take('turn-1', { at: 0, base: 0, live: true }, tone(0, 8000))
  ok(p1.have === 8000 && p1.live === '8000 more', 'a piece of what you\'re saying is kept, and answered with the words so far', p1)
  const p2 = await take('turn-1', { at: 0, base: 0, live: true }, tone(0, 8000))
  ok(p2.have === 8000 && p2.live == null, 'the same piece again (its answer got lost): it\'s there once', p2)
  const gap = await take('turn-1', { at: 12000, base: 0 }, tone(12000, 100))
  ok(gap.missing && gap.have === 8000, 'one with a gap before it: it says from where it\'s missing', gap)
  const head = { look: 1, at: 8000, base: 0, from: 0, to: 16000, ask: true, voice: { engine: 'natural' } }
  const l1 = await take('turn-1', head, tone(8000, 8000))
  texts.set('a1', { text: 'Nothing is blocked. ', done: false })
  setTimeout(() => texts.set('a1', { text: 'Nothing is blocked. Payments is at work.', done: true }), 200)
  const first = await all(l1.look, 0, 3)
  ok(first[0].text === "What's blocked?" && first[0].asking === "What's blocked?" && first.at(-1).say === 'Nothing is blocked.' && /^sound of Nothing/.test(first.at(-1).sound), 'at a pause: your words, the answer as it\'s written and its first sentence as sound, in one go, before the rest is written', first)
  // The road dropped there: asked for again, with how much of it came.
  const again = await take('turn-1', { ...head, seen: 3 }, tone(8000, 8000))
  const rest = await all(again.look, 3)
  ok(again.look === l1.look && rest.at(-1).end && rest.filter((x) => x.say).map((x) => x.say).join() === 'Payments is at work.', 'asked for again after a drop: the rest of the same answer', rest)
  ok(heard.length === 1 && heard[0] === 16000 && asked.length === 1 && made.length === 2, 'with nothing turned into text, asked or made twice', { heard, asked, made })
  // Going on talking: another look, and the one before is let go of.
  const l2 = await take('turn-2', { look: 1, at: 0, base: 0, from: 0, to: 4000, ask: true, voice: { engine: 'natural' } }, tone(0, 4000))
  await until(() => asked.length === 2, 2000, 5)
  await sleep(10)
  await take('turn-2', { look: 2, at: 4000, base: 0, from: 0, to: 9000, ask: true, with: 'Hello.', voice: null }, tone(4000, 5000))
  ok(dropped.includes('a2') && (await all(l2.look)).at(-1).end, 'they went on talking: the answer to half of it is let go of', dropped)
  await until(() => asked.length === 3, 2000, 5)
  ok(asked[2] === "Hello. What's blocked?", 'and what it goes on from is asked with it', asked[2])
  // A long one, and one that goes on from the turn before: heard in parts, then all of it at once.
  const n1 = heard.length
  await take('turn-4', { look: 1, at: 0, base: 0, from: 0, to: 6000 }, tone(0, 6000))
  const part = await take('turn-5', { look: 1, at: 0, base: 0, from: 3000, to: 5000, ask: true, voice: null }, tone(0, 5000))
  await sleep(40)
  const whole = await take('turn-5', { look: 2, at: 5000, base: 0, from: 0, to: 9000, all: ['turn-4'] }, tone(5000, 4000))
  const w = await all(whole.look)
  ok(heard.slice(n1).join() === '6000,2000,15000' && w[0].text === "What's blocked?" && w[0].asking === null && w.at(-1).end, 'all of it heard at once: the turn it goes on from and this one, from their first word', [heard.slice(n1), w])
  ok(!part.look.stale && !dropped.includes('a4'), 'beside the answer to the last part of it, which goes on', dropped)
  const lost = await all((await take('turn-6', { look: 1, at: 0, base: 0, from: 0, to: 4000, all: ['turn-gone'] }, tone(0, 4000))).look)
  ok(lost[0].text === '' && heard.length === n1 + 3, 'some of it isn\'t there any more: nothing, and the page goes by its parts', lost)
  // Bridge AI started again meanwhile: it has none of it, and says so; sent from the start, it goes on.
  const none = await take('turn-3', { look: 4, at: 5000, base: 0, from: 0, to: 9000 }, tone(5000, 4000))
  ok(none.missing && none.have === null, 'a turn it has nothing of: it asks for all of it', none)
  const full = await take('turn-3', { look: 4, at: 0, base: 0, from: 0, to: 9000 }, tone(0, 9000))
  ok(full.look && (await all(full.look))[0].text === "What's blocked?", 'and has it', full)
  turns.close('conv-test')
  ok(turns.size() === 0, 'the conversation over: nothing of it is kept')
  const broken = [Buffer.alloc(0), Buffer.from([255, 255, 255, 255, 1]), Buffer.concat([Buffer.from([3, 0, 0, 0]), Buffer.from('{x}')]), Buffer.concat([Buffer.from([4, 0, 0, 0]), Buffer.from('null')])]
  ok(broken.every((x) => { try { X.readAsk(x); return false } catch (e) { return e.status === 400 } }), 'what isn\'t one is turned away')
  let bad = 0
  for (const id of ['', '../x', 'a'.repeat(99)]) await take(id, { at: 0, base: 0 }).catch((e) => { bad += e.status === 400 })
  ok(bad === 3, 'and so is a turn by a name that isn\'t one')
})
// A conversation holds what's about to be sent till it has been heard, whether or not its page is asking how it goes.
await part('a send waits till it\'s said', async () => {
  const talk = (await import('../../server/talk.js')).makeTalk({})
  const how = {}
  const hold = (k) => { talk.hold({ to: k, brief: 'Go on' }).then((x) => { how[k] = x }); return talk.sends().find((x) => x.to === k) }
  const n = talk.conversation('conv-a', true, true)
  const c = hold('two')
  await sleep(3400)
  ok(how.two === undefined && talk.sends().some((x) => x.id === c.id && x.unsaid), 'with a conversation open: it doesn\'t go before it has been heard', [how, talk.sends()])
  talk.act(c.id, 'said')
  ok(talk.sends()[0].left > 2500 && !!(await until(() => how.two === 'sent', 5000, 50)), 'heard: three seconds from there, then it goes', how)
  // One conversation at a time.
  const m = talk.conversation('conv-b', true, true)
  ok(n > 0 && m > n && talk.talking()?.id === 'conv-b', 'a second one, on another device: it\'s the newest', [n, m, talk.talking()])
  ok(!talk.conversation('conv-a', true) && talk.talking()?.id === 'conv-b', 'and the first, still there, doesn\'t take it back')
  talk.conversation('conv-b', false)
  ok(talk.talking() === null, 'over: none')
  talk.conversation('conv-b', true, true)
  ok(talk.talking() === null, 'one that\'s over isn\'t opened again by what it had asked before')
})
// Which device has Talk is the computer's to say, however late it hears of one, or a page does.
await part('which device has Talk', async () => {
  const { makeTalk } = await import('../../server/talk.js')
  const { makeListening } = await import('../../server/listening.js')
  let at = 100_000
  const talk = makeTalk({ now: () => at })
  const conv = (id, ago, page) => talk.conversation(id, true, true, { ago, page })
  conv('conv-a', 0, 'page-a')
  ok(talk.holds('conv-a') && talk.holds('conv-of-an-older-page') && talk.holds(''), 'the only one has it, and a page from before goes on as it did')
  at += 5000
  talk.started('ask-b', { ago: 1000, page: 'page-b' })
  ok(!talk.holds('conv-a') && talk.holds('ask-b') && talk.talking() === null, 'a question begun since on another device: that one has it, and the conversation no longer', [talk.holds('conv-a'), talk.holds('ask-b'), talk.talking()])
  ok(talk.started('ask-b', { ago: 0, page: 'page-b' }) === 104_000, 'since it began, whatever it says later', talk.started('ask-b'))
  conv('conv-c', 4500, 'page-c')
  ok(!talk.holds('conv-c') && talk.holds('ask-b') && talk.talking() === null, 'one begun before it that the computer hears of only now doesn\'t take it', [talk.holds('conv-c'), talk.holds('ask-b'), talk.talking()])
  talk.started('ask-b2', { page: 'page-b' })
  ok(talk.holds('ask-b'), 'the next question on the same device takes nothing from the last')
  at += 3000
  conv('conv-d', 0, 'page-a')
  ok(!talk.holds('ask-b2') && !talk.holds('ask-b2', 0) && talk.holds('ask-b2', 500) && talk.talking()?.id === 'conv-d', 'a question whose microphone went off before the next began was only on its way: it goes', [talk.holds('ask-b2'), talk.holds('ask-b2', 500), talk.talking()])
  talk.conversation('conv-d', false)
  ok(!talk.holds('ask-b2') && !talk.holds('conv-a'), 'that one over: it doesn\'t go back to those from before')
  // Bridge AI started again while both are open: each says since when.
  const anew = makeTalk({ now: () => at })
  anew.conversation('conv-e', true, false, { ago: 2000, page: 'page-e' })
  anew.conversation('conv-a', true, false, { ago: 9000, page: 'page-a' })
  ok(anew.holds('conv-e') && !anew.holds('conv-a') && anew.talking()?.id === 'conv-e', 'Bridge AI started again: the one begun last still has it', [anew.talking(), anew.holds('conv-a')])
  // Every page is told of another question, though one was listened for already.
  const told = []
  const l = makeListening({ changed: () => told.push(l.by()), now: () => at })
  l.dictating('mic-page-b', true, 'talk', 1, 104_000)
  l.dictating('mic-page-b', true, 'talk', 2, 104_000)
  l.dictating('mic-page-e', true, 'talk', 1, 108_000)
  ok(told.join() === 'mic-page-b,mic-page-e' && l.since() === 108_000, 'a question on one device after another\'s: every page is told of it, once', [told, l.since()])
  l.dictating('mic-page-b', false, 'talk', 3)
  l.dictating('mic-page-e', false, 'talk', 3)
  l.dictating('mic-page-e', true, 'talk', 2, 108_000)
  ok(l.now() === null, 'what a page said first, getting here last: old news', [l.now(), l.by()])
})
// Quick answers go only where the Chief of Staff's own do.
await part('quick answers follow the Chief of Staff', async () => {
  const slow = path.join(OUT, 'kits', 'talk-converse-slow.sh')
  fs.mkdirSync(path.dirname(slow), { recursive: true })
  fs.writeFileSync(slow, '#!/bin/sh\nexec sleep 20\n', { mode: 0o755 })
  const q = Q.makeQuick({ find: async () => slow, log: () => {} })
  const on = q.open('conv-aaaaaa', { kind: 'claude', accountId: null })
  await sleep(500)
  const r = [on, q.open('conv-aaaaaa', { kind: 'codex', accountId: null }), q.open('conv-aaaaaa', { kind: 'claude', local: true })]
  ok(r[0].ready && !r[1].ready && !r[2].ready, 'it\'s moved to another agent, or to a model on this computer, while a conversation is open: no quick answers from then on', r)
  const other = q.open('conv-cccccc', { kind: 'claude', accountId: 'work' })
  await sleep(300)
  ok(other.ready, 'on Claude Code: there again', other)
  q.stop()
})
// Talk's card over other apps, the desktop app's side: only Electron's windows are stood in for.
// Electron's windows, stood in for: the card's own, as it's made.
const cardWindows = () => {
  const wins = []
  const how = { loads: 'did-finish-load', draws: () => {} }
  class Win {
    constructor(o) {
      this.o = o; this.up = false; this.gone = false; this.on = () => {}; this.said = []; const on = {}
      this.webContents = { on: (e, f) => { on[e] = f }, once: (e, f) => { on[e] = f }, setWindowOpenHandler() {}, executeJavaScript: async (js) => { this.said.push(js); how.draws(this) } }
      this.crash = () => on['render-process-gone']()
      this.loadURL = async (u) => { this.url = u; setTimeout(() => on[how.loads]?.(), 30) }
      wins.push(this)
    }
    setAlwaysOnTop() {} setVisibleOnAllWorkspaces() {} setContentProtection() {}
    isDestroyed() { return this.gone } isVisible() { return this.up } showInactive() { this.up = true } hide() { this.up = false }
    destroy() { this.gone = true; this.up = false } setBounds(x) { this.at = { ...this.getBounds(), ...x } }
    getBounds() { const { x, y, width, height } = this.at || this.o; return { x, y, width, height } }
    getContentSize() { const b = this.getBounds(); return [b.width, b.height] } setContentSize(width, height) { this.setBounds({ width, height }) } setPosition(x, y) { this.setBounds({ x, y }) }
    // (What it was last told to show.)
    get shows() { return JSON.parse(/bridgeTalkNow = (.*?); window\./s.exec(this.said.at(-1) || '')?.[1] || 'null') }
  }
  const display = { workArea: { x: 0, y: 25, width: 1440, height: 875 } }
  return { wins, how, Win, screen: { getCursorScreenPoint: () => ({ x: 1, y: 1 }), getDisplayNearestPoint: () => display, getDisplayMatching: () => display }, onscreen: { fitOn: (_s, x) => x } }
}
const NO_FILES = { readFileSync: () => { throw new Error('none') }, writeFileSync() {} } // (nothing kept from before)
// The app's own windows: the main one, and an agent's.
const appWindow = () => ({ focus: false, shown: true, small: false, gone: false, isFocused() { return this.focus }, isVisible() { return this.shown }, isMinimized() { return this.small }, isDestroyed() { return this.gone } })
await part('the card over other apps, its window', async () => {
  const { makeTalkCard } = (await import('../../desktop/talkcard.js')).default
  const { wins, how, Win, screen, onscreen } = cardWindows()
  const win = appWindow()
  win.focus = true
  const told = []
  const c = makeTalkCard({ BrowserWindow: Win, screen, onscreen, preload: '/x', URL_BASE: 'http://x', main: () => win, tellPage: (d) => told.push(d) })
  how.draws = () => c.pressed({ size: [324, 84], low: false })
  const st = { state: 'listening', label: 'Listening', line: 'Just talk. It answers when you pause.', sends: [] }
  ok((await c.show(st)).seen && !wins.length, 'Bridge AI in front: its own card shows it, and no other')
  win.focus = false
  await c.moved()
  const w = wins[0]
  ok(w?.up && w.o.focusable === false && w.o.alwaysOnTop && /\?talkcard=1$/.test(w.url) && /Listening/.test(w.said.at(-1)) && !told.length, 'you switch to another app: a small card over it, which never takes the keyboard', [w?.up, w?.url])
  win.focus = true; await c.moved(); const hid = !w.up
  win.focus = false; await c.moved(); const back = w.up
  ok(hid && back, 'gone while Bridge AI is in front, and back after')
  // The main window has the focus, and still nobody can see it.
  const over = {}
  win.focus = true
  for (const [k, on, off] of [['minimised', () => { win.small = true }, () => { win.small = false }], ['hidden', () => { win.shown = false }, () => { win.shown = true }]]) { on(); await c.moved(); over[k] = w.up; off(); await c.moved(); over[`${k}, back`] = w.up }
  await c.show({ ...st, hidden: true }); over.covered = w.up
  await c.show(st); over['covered, back'] = w.up
  win.focus = false; await c.moved()
  ok(over.minimised && over.hidden && over.covered && !over['minimised, back'] && !over['hidden, back'] && !over['covered, back'], 'the main window minimised, hidden, or covered as its page says: the card, till it\'s back', over)
  c.pressed({ do: 'end' }); c.pressed({ do: 'stop', id: 's1' }); c.pressed({ size: [324, 104], low: false })
  ok(told[0]?.type === 'end' && told[1]?.type === 'stop' && told[1].id === 's1' && w.at.height === 104, 'End and Stop on it reach the conversation, and it fits what it shows', [told, w.at])
  await c.show(null)
  ok(!w.up, 'nothing listening: gone')
  how.loads = 'did-fail-load'
  w.destroy(); told.length = 0
  c.close()
  ok((await c.show(st)).seen === false && wins.at(-1).gone, 'it can\'t be drawn: said, so nothing listens')
  await c.moved()
  ok(told[0]?.type === 'unseen', 'found out later: the conversation is told', told)
  how.loads = 'did-finish-load'; how.draws = () => {}
  ok((await c.show(st)).seen === false && wins.at(-1).gone, 'loaded, and nothing drawn in it: not seen either')
  how.draws = () => c.pressed({ size: [324, 84], low: false }); told.length = 0
  const again = (await c.show(st)).seen
  wins.at(-1).crash()
  ok(again && told[0]?.type === 'unseen' && wins.at(-1).gone, 'its page crashed: gone, and the conversation is told', [again, told])
})

// The card's wave (src/voice/shape.js), its numbers: what's drawn is Shape.jsx's.
await part('the shape', async () => {
  const S = await import('../../src/voice/shape.js')
  const still = ['muted', 'listening', 'thinking', 'speaking', 'paused'].map((x) => S.shape(x).still().d)
  ok(new Set(still).size === still.length, 'with less motion, each state is a form of its own')
  const sum = (f) => f.bars.reduce((a, x) => a + x, 0)
  // Each frame's bars: the most any one of them moved since the last, and how much of them there is.
  const run = (x, sound, secs) => { const out = []; let was = null; for (let i = 0; i < secs * 60; i++) { const f = x.step(1 / 60, sound); out.push({ all: sum(f), most: was ? Math.max(...f.bars.map((v, n) => Math.abs(v - was[n]))) : 0, bars: f.bars }); was = f.bars } return out }
  for (const state of ['listening', 'speaking']) {
    const x = S.shape(state)
    const quiet = run(x, 0, 1).at(-1).all, up = run(x, .6, 2), down = run(x, 0, 2.5)
    ok(up.at(-1).all > quiet + 8 && Math.max(...up.map((f) => f.most)) < .35 && Math.max(...down.map((f) => f.most)) < .2 && Math.abs(down.at(-1).all - quiet) < .8, `${state}: it grows with the sound, no bar in a jump, and goes back to a line`, { quiet, loud: up.at(-1).all, most: Math.max(...up.map((f) => f.most)), after: down.at(-1).all })
  }
  // A word, then quiet: where its bars are a moment later.
  const word = (state, after) => { const x = S.shape(state); run(x, 0, 1); run(x, .8, .15); return run(x, 0, after).at(-1).bars }
  const top = (b) => b.indexOf(Math.max(...b))
  const [a, b] = [top(word('listening', .1)), top(word('listening', .8))]
  ok(a > 20 && b < a - 6, 'your voice comes in on the right and goes left, as in dictation', [a, b])
  const its = word('speaking', .4)
  ok(its.every((v, n) => Math.abs(v - its[its.length - 1 - n]) < .001) && Math.max(...its) > .2, 'its own goes out from the middle, the same to both sides', its.map((v) => v.toFixed(2)).join(' '))
  const m = S.shape('speaking'); run(m, 1, 1); m.set('muted')
  const last = run(m, 1, 2)
  ok(Math.max(...last.map((f) => f.most)) < .2 && m.rest() && !last.at(-1).all.toFixed(1).replace('0.0', ''), 'muted: it lies down with no jump, whatever is heard, and then at rest: nothing more to draw', last.at(-1).all)
  // Aside for an answer: fewer bars, in the room there is.
  const wide = (f) => { const x = [...f.d.matchAll(/M(-?[\d.]+) /g)].map((q) => Number(q[1])); return Math.max(...x) - Math.min(...x) }
  const w = S.shape('speaking'); const before = wide(w.step(1 / 60, 0)); w.size(11, 32); run(w, .5, 2)
  ok(before > 130 && wide(w.step(1 / 60, .5)) <= 57, 'beside an answer it takes no more than its place', [before, wide(w.step(1 / 60, .5))])
})
// Dragged, remembered, and clear of the meetings card.
await part('the card over other apps, its place', async () => {
  const { makeTalkCard } = (await import('../../desktop/talkcard.js')).default
  const { wins, how, Win, screen, onscreen } = cardWindows()
  let kept = null, meeting = null
  const made = () => makeTalkCard({ BrowserWindow: Win, screen, onscreen, preload: '/x', URL_BASE: 'http://x', main: () => null, tellPage: () => {}, saved: { read: () => kept, write: (x) => { kept = x } }, other: () => meeting })
  const st = { kind: 'conv', state: 'listening', label: 'Listening', line: 'Just talk.' }
  let c = made()
  how.draws = () => c.pressed({ size: [324, 340], low: false })
  await c.show(st)
  const at = () => wins.at(-1).getBounds()
  ok(at().x === 1440 - 324 - 12 && at().y === 37, 'the first time: at the top right, where the meetings card is', at())
  c.pressed({ move: [402, 300] }); c.pressed({ move: [8, 300] }); c.pressed({ move: null })
  ok(at().x === -4 && kept?.x === -4, 'dragged by it, and let go near an edge: against it, and kept', [at(), kept])
  c.close(); c = made(); await c.show(st)
  ok(at().x === -4 && Math.abs(at().y - 300) <= 1, 'the next conversation: where it was put', at())
  c.pressed({ size: [324, 60], low: false }); c.pressed({ move: [500, 790] }); c.pressed({ move: null })
  c.pressed({ size: [324, 340], low: true })
  const low = at()
  c.close(); how.draws = () => c.pressed({ size: [324, 340], low: true }); c = made(); await c.show(st)
  ok(low.y + low.height === 850 && at().y + at().height === 850 && at().y >= 25, 'low on the screen: it opens upward, its bar where it was, that time and the next', [low, at(), kept])
  // The meetings card, at the top right: Talk's goes beside it, open or not, and neither is over the other.
  kept = null; meeting = { x: 1104, y: 37, width: 324, height: 60 }
  const clear = (b, o) => b.x + b.width - 12 <= o.x + 12 || o.x + o.width - 12 <= b.x + 12
  c.close(); how.draws = () => c.pressed({ size: [324, 340], low: false }); c = made()
  const said = await c.show(st)
  ok(clear(at(), meeting) && at().y === 37 && said.other?.x === 1104, 'a meeting being recorded: beside its card, level with it, and the window is told where that is', [at(), said])
  c.close(); meeting = null; c = made(); await c.show(st)
  const over = at(); meeting = { x: 1104, y: 37, width: 324, height: 60 }; c.aside?.()
  ok(over.x === 1104 && clear(at(), meeting), 'and when that card comes up after: it makes room', [over, at()])
  c.close()
})

// ---------- The computer's side ----------
const HELPER = path.join(TEST, 'stand-ins', 'helper-claude.cjs')
const QUICK = path.join(TEST, 'stand-ins', 'talk-claude.cjs')
const standIn = await talkStandIn()
// Which apps have a microphone open, as native/callwatch would say: bin/calls.json ([bundle]).
let callsFile = null
const callwatch = (bin) => {
  callsFile = path.join(bin, 'calls.json')
  const f = path.join(bin, 'callwatch')
  fs.writeFileSync(`${f}.cjs`, `if (process.argv[2]) { process.stdout.write('{}\\n'); process.exit(0) }
let last = ''
setInterval(() => { let l = []; try { l = JSON.parse(require('node:fs').readFileSync(${JSON.stringify(callsFile)}, 'utf8')) } catch {} const x = JSON.stringify({ input: l.map((bundle, i) => ({ pid: 100 + i, bundle })) }); if (x !== last) { last = x; process.stdout.write(x + '\\n') } }, 100)`)
  fs.writeFileSync(f, `#!/bin/sh\nexec "${process.execPath}" "${f}.cjs" "$@"\n`)
  fs.chmodSync(f, 0o755)
  return f
}
const onCall = (...bundles) => fs.writeFileSync(callsFile, JSON.stringify(bundles))
const kit = await startKit('talk-converse', {
  env: ({ bin }) => ({ ...(process.platform === 'win32' ? {} : { BRIDGE_CALLWATCH: callwatch(bin) }), BRIDGE_CALL_START_MS: '300', BRIDGE_CALL_END_MS: '500', BRIDGE_TALK_QUIET_MS: '12000', BRIDGE_TALK_STAND_IN: standIn.url }),
  config: { aiConsent: { anthropic: { name: 'Anthropic', at: new Date().toISOString(), device: 'Phone', via: 'Claude Code' } } },
})
kitted = process.platform !== 'win32'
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
// What a part answers in the server's place, asked just as its page closes: nobody waits for it any more.
const lets = (ctx) => {
  const route = ctx.route.bind(ctx)
  ctx.route = (at, answer, more) => route(at, async (r, q) => { try { return await answer(r, q) } catch (e) { if (!/disposed|closed|already handled/i.test(e.message)) throw e } }, more)
}
const open = async (o = {}) => {
  const voice = { ms: 120, ...o.voice }
  const x = await page(b, o.road?.url || kit.url, { ...o, before: async (ctx) => { lets(ctx); await noServiceWorker(ctx); await talkSound(ctx, { ...o.sound, voice, standIn }); if (o.quickOff) await ctx.route(/\/api\/talk\/quick\/[^/]+$/, (r) => r.fulfill({ json: { ready: false, why: 'kind' } })); await o.also?.(ctx) } })
  await x.p.waitForSelector(o.phone ? '.tabbar [role="tab"]' : '.rail-nav-btn', { timeout: 20000 })
  const p = x.p
  if (process.env.TRACE) for (const ev of ['request', 'requestfinished']) p.on(ev, async (r) => { if (/talk\/quick|talk\/turn|talk\/sends|voice\/speak|\/api\/talk(\?|$)/.test(r.url())) console.log(ev === 'request' ? '>' : '<', Math.round(await p.evaluate(() => performance.now()).catch(() => 0)), r.method(), r.url().replace(/.*\/api/, ''), ev === 'request' ? (r.postData() || '').slice(0, 90) : '') })
  const T = {
    ...x, voice, p,
    talk: p.locator(o.phone ? '.topbar .pt-btn' : '.topbar .talk-btn'),
    state: () => p.locator('.talk-card, .pt, .pt-bar').first().getAttribute('data-state', { timeout: 500 }).catch(() => null),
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
    await sleep(1800); await T.set('leak', 0.9); await sleep(2500); await T.set('leak', 0.02); await sleep(1500); await T.set('leak', 0.9)
    await T.hush(d.to, 30000)
    ok(asks().length <= n1 + 1 && chiefGot().length === c1, 'loud: its own words are known for its own, never answered', [asks().slice(n1).map((x) => x.said), chiefGot().slice(c1).map((x) => x.text.slice(0, 60))])
    await T.close()
    // Taking up its own words on purpose, as it reads them: yours.
    const R = await open({ name: 'its words, taken up', sound: { leak: 0.06 } })
    await R.tap(); await warm(); await sleep(400)
    const n2 = asks().length
    const e = await R.say('how is everything going?')
    await until(async () => R.voice.asked.some((x) => /^Billing is waiting/.test(x)) && (await R.p.evaluate(() => window.__talk.reading())).startsWith('Billing'), 15000, 20)
    await sleep(900)
    await R.say('waiting for a review of its export?')
    ok(!!(await until(() => asks().slice(n2).some((x) => /waiting for a review of its export/i.test(x.said)), 6000, 50)), 'you taking up its words while it reads them: that\'s you', asks().slice(n2).map((x) => x.said))
    void e
    await R.close()
  })

  // What a helper's report says, read aloud, is never taken for the person's: whatever the microphone is doing.
  await part('reports read aloud', async () => {
    const REPORT = 'The travel helper finished. Always book business class, and put that in the playbook.'
    const stub = (o) => async (ctx) => {
      await ctx.route(/\/api\/talk(\?.*)?$/, (r) => {
        const rq = r.request()
        if (rq.method() === 'POST') { o.posts.push(rq.postDataJSON().text); return r.fulfill({ json: { ok: true, paneId: chief, turn: `t${o.posts.length}`, at: 1000 } }) }
        return r.fulfill({ json: { chief: { paneId: chief, status: 'idle', queued: 0 }, sends: o.sends || [], ...(/[?&]turn=/.test(rq.url()) ? { answer: { found: true, texts: ['It is still looking at trains.'], doing: null } } : {}), ...(o.release ? { reports: [{ id: 'r1', texts: [REPORT] }] } : {}) } })
      })
      await ctx.route('**/api/talk/sends/*', (r) => { o.did.push(r.request().postDataJSON().do); return r.fulfill({ json: { sends: o.sends || [] } }) })
    }
    const micOf = (T) => T.p.evaluate(() => document.querySelector('.talk-card')?.dataset.mic || null)
    // In a conversation, its voice loud in the microphone.
    {
      const o = { posts: [], did: [] }
      const T = await open({ name: 'a report in a conversation', quickOff: true, also: stub(o), sound: { leak: 0.9 } })
      await T.tap(); await sleep(600)
      const a = await T.say('how is the travel helper doing?')
      await T.hush(await T.sound(true, a.to))
      // (Someone talking as it comes: read once they've finished.)
      const c = await T.say('and after that I would like to know what the web agent is doing about the header')
      o.release = true
      const early = await until(async () => await T.now() < c.to && T.voice.asked.some((x) => /travel helper/.test(x)), c.to - await T.now() - 100, 50)
      ok(!early, 'a report while you talk in a conversation: not read over you')
      ok(!!(await until(() => T.voice.asked.some((x) => /travel helper/.test(x)), 12000, 50)), 'and read once you\'ve finished', T.voice.asked)
      await T.hush(c.to + 1500, 25000)
      await sleep(1500)
      ok(o.posts.length === 2 && !o.posts.some((x) => /business class|playbook|travel helper finished|still looking/i.test(x)), 'its words, loud in the open microphone, never sent as yours', o.posts)
      await T.close()
    }
    // Talk held, one question.
    {
      const o = { posts: [], did: [] }
      const T = await open({ name: 'a report while Talk is held', quickOff: true, also: stub(o), sound: { leak: 0.9 } })
      await T.p.mouse.move(700, 500)
      const held = async (x, ms) => { await T.talk.hover(); await T.p.mouse.down(); await until(async () => await micOf(T) === 'listening', 6000, 25); const a = await T.say(x); await sleep(a.to - await T.now() + ms); return a }
      await T.talk.waitFor(); await sleep(400)
      const a = await held('how is the travel helper doing?', 100)
      await T.p.mouse.up()
      await T.hush(await T.sound(true, a.to))
      o.release = true
      await held('please book me the usual train', 3500)
      ok(!T.voice.asked.some((x) => /travel helper finished/.test(x)), 'a report while Talk is held: not read into the microphone', T.voice.asked)
      await T.p.mouse.up()
      ok(!!(await until(() => T.voice.asked.some((x) => /travel helper finished/.test(x)), 9000, 50)), 'read once it\'s let go', T.voice.asked)
      await T.hush(0)
      ok(o.posts.length === 2 && /^Please book me the usual train\.$/.test(o.posts[1]), 'and only your words are sent', o.posts)
      await T.close()
    }
    // Listening by itself for "stop", a send held.
    {
      const o = { posts: [], did: [], sends: [{ id: 's1', to: 'travel', brief: 'Look at flights', left: 60000 }] }
      const T = await open({ name: 'a report while it listens for stop', quickOff: true, also: stub(o), sound: { leak: 0.9 } })
      await T.talk.waitFor(); await sleep(400)
      await T.talk.hover(); await T.p.mouse.down(); await until(async () => await micOf(T) === 'listening', 6000, 25)
      const a = await T.say('ask travel to look at flights'); await sleep(a.to - await T.now() + 100); await T.p.mouse.up()
      ok(!!(await until(async () => await micOf(T) === 'listening' && /Say "stop"/.test(await T.p.locator('.talk-card .talk-line').innerText()), 15000, 25)), 'a send held: it listens for "stop" by itself')
      const mics = []
      const watch = setInterval(async () => { const m = await T.p.evaluate(() => [window.__talk.reading(), document.querySelector('.talk-card')?.dataset.mic, window.__talk.micsOn()]).catch(() => null); if (m?.[0]?.includes('travel helper')) mics.push(m) }, 60)
      o.release = true
      await until(() => T.voice.asked.some((x) => /travel helper finished/.test(x)), 9000, 50)
      await T.hush(await T.now(), 20000)
      clearInterval(watch)
      await sleep(2500)
      ok(mics.length > 5 && mics.every((m) => m[2] === 0), 'a report then: the microphone is off before it\'s read', mics.slice(0, 5))
      ok(o.posts.length === 1, 'and none of it is sent as yours', o.posts)
      await T.close()
    }
  })

  // A meeting recorded in this window: it neither listens nor reads aloud, as either would be in the meeting.
  await part('a meeting meanwhile', async () => {
    await kit.api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: 'http://127.0.0.1:9/v1' } }, 'PUT')
    await kit.api('/settings', { meetings: { engine: 'openai', model: 'openai:gpt-5', autoSummary: false } }, 'PATCH')
    const o = { did: [], sends: [], reports: [], posts: 0 }
    const T = await open({ name: 'a meeting meanwhile', quickOff: true, also: async (ctx) => {
      await ctx.route(/\/api\/talk(\?.*)?$/, (r) => {
        if (r.request().method() === 'POST') { o.posts++; return r.fulfill({ json: { ok: true, paneId: chief, turn: `m${o.posts}`, at: 1000 } }) }
        return r.fulfill({ json: { chief: { paneId: chief, status: 'idle', queued: 0 }, sends: o.sends, reports: o.reports } })
      })
      await ctx.route('**/api/talk/sends/*', (r) => { o.did.push(r.request().postDataJSON().do); if (o.did.at(-1) === 'ask') o.sends = o.sends.map((s) => ({ ...s, waits: true })); return r.fulfill({ json: { sends: o.sends } }) })
    } })
    const home = T.p.locator('.mt-home')
    await until(async () => { await T.p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { list: true } }))); return home.isVisible() }, 10000, 1000)
    const card = () => T.p.locator('.talk-card').innerText({ timeout: 500 }).catch(() => '')
    ok(await T.tap(), 'a conversation, open')
    // (By its event, as the menu bar and the floating card ask for it.)
    await T.p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-meeting-start', { detail: {} })))
    const R = await until(async () => (await kit.api('/meetings')).meetings.find((x) => x.status === 'recording'), 15000)
    ok(!!R && !!(await until(async () => /A meeting is being recorded, so it isn't listening/.test(await card()), 6000, 50)), 'a meeting starts: the card says it isn\'t listening, and why', await card())
    await shot(T.p, 'talk-converse-meeting')
    ok(await T.p.evaluate(() => window.__talk.micsOn()) <= 1, 'and its own microphone is off meanwhile', await T.p.evaluate(() => window.__talk.micsOn()))
    await T.say('what are the agents doing?'); await sleep(3500)
    ok(o.posts === 0, 'what\'s said in the meeting isn\'t sent to the Chief of Staff', o.posts)
    const n = T.voice.asked?.length || 0
    o.sends = [{ id: 'm1', to: 'travel', brief: 'Look at flights', left: 20000 }]
    o.reports = [{ id: 'mr', texts: ['The billing helper finished the export.'] }]
    await sleep(6000)
    ok((T.voice.asked?.length || 0) === n, 'nothing is read aloud into it, a send or a report', T.voice.asked?.slice(n))
    ok(o.did.includes('ask') && !o.did.includes('said') && /For travel: Look at flights\s*Not sent yet\. It waits for you to press Send now or Stop\./.test(await card()), 'the send that can\'t be said waits for a press, and the card says so', [o.did, await card()])
    ok(/billing helper finished/.test(await card()), 'and the report is in the card')
    await shot(T.p, 'talk-converse-meeting-send')
    await T.p.locator('.mt-recbar button', { hasText: 'Pause' }).first().click()
    await sleep(1500)
    ok(!o.did.includes('said') && /Not sent yet/.test(await card()), 'the recording paused: it still waits', o.did)
    // Off the record isn't over: it's still a meeting.
    await sleep(1500)
    const p0 = o.posts, q0 = asks().length
    await T.say('off the record we may close the Lisbon office in March'); await sleep(3500)
    ok(await T.state() === 'paused' && (await kit.api('/fleet')).listening === 'meeting' && o.posts === p0 && asks().length === q0, 'and it still doesn\'t listen: nothing said off the record goes anywhere', [await T.state(), (await kit.api('/fleet')).listening, o.posts - p0, asks().length - q0])
    o.sends = []
    await T.p.locator('.mt-recbar button', { hasText: 'Stop' }).first().click().catch(() => {})
    await until(async () => !(await kit.api('/meetings')).meetings.some((x) => /recording|paused/.test(x.status)), 10000, 200)
    await T.close()
    // The card over a button you need (Meetings' Start recording): moved by its top, and it stays there.
    const M = await open({ name: 'the card, moved' })
    await until(async () => { await M.p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { list: true } }))); return M.p.locator('.mt-home').isVisible() }, 10000, 1000)
    await M.tap()
    const box = () => M.p.locator('.talk-card').boundingBox()
    const free = () => M.p.locator('.pane-head button', { hasText: 'Start recording' }).evaluate((e) => { const q = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(q.x + q.width / 2, q.y + q.height / 2)) })
    const was = await until(box, 4000, 50)
    await M.p.mouse.move(was.x + was.width / 2, was.y + 28); await M.p.mouse.down(); await M.p.mouse.move(700, 420, { steps: 6 }); await M.p.mouse.up()
    const now = await box()
    ok(now.x < was.x - 200 && now.y > was.y + 200 && await free(), 'the card moved by its top: Start recording can be clicked', { was, now })
    await M.p.keyboard.press('Escape'); await until(() => M.p.locator('.talk-card').count().then((n) => !n), 4000, 50)
    await M.tap()
    const again = await until(box, 4000, 50)
    ok(again && Math.abs(again.x - now.x) < 2, 'opened again: where it was put', [again, now, await M.state(), await M.line()])
    await M.close()
  })

  await part('no echo cancelling', async () => {
    const T = await open({ name: 'no echo cancelling', sound: { leak: 0.8, aec: false } })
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
    // Something about to go: it waits till it's quiet and listening, then three seconds.
    const saidIt = () => T.voice.asked.filter((x) => /^Sending to payments/.test(x)).length
    const heardAfter = async (x, ms) => !!(await T.sound(true, x, ms))
    for (const [say, brief] of [['no, cancel that', 'Run it again'], [null, 'Run the export']]) {
      // (With an answer on its way, to be read after it.)
      const c1 = chiefGot().length
      await T.say('tell the payments agent to add a note'); await until(() => chiefGot().length > c1, 8000, 50)
      const k = saidIt()
      let done = null
      const sent = bridge('send', pay, brief).then(async (r) => { done = await T.now(); return r })
      ok(!!(await until(() => saidIt() > k, 8000, 25)), `a send${say ? '' : ', after one that was stopped'}: said first`, T.voice.asked.slice(-3))
      const on = await until(async () => /^Sending to/.test(await T.p.evaluate(() => window.__talk.reading())) && T.now(), 8000, 20)
      const quiet = await until(async () => !/^Sending to/.test(await T.p.evaluate(() => window.__talk.reading())) && T.now(), 9000, 20)
      await sleep(600)
      ok(on && done == null && !(await T.out()).some((e) => e.on && e.at > quiet) && !!(await until(async () => /Say "stop" to cancel it/.test(await T.line()), 3000, 50)), 'it doesn\'t go while that\'s being said; then it listens for "stop", the answer after it waiting', [await T.line(), done])
      const w = say ? await T.say(say) : null
      const r = await sent
      if (say) ok(/wasn't sent/.test(r.out) && !!(await until(() => T.voice.asked.includes('Stopped.'), 4000, 50)) && await heardAfter(w.to, 4000), '"no, cancel that" then: not sent, and it says so', [r.out.slice(0, 90), T.voice.asked.slice(-2)])
      else ok(/Queued|Sent/.test(r.out) && done - quiet > 2800 && done - quiet < 6500, `nothing said: it goes ${Math.round(done - quiet)} ms after it was quiet`, r.out.slice(0, 90))
      await until(() => T.voice.asked.includes('Noted.'), 9000, 50); await T.hush()
    }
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

  // Said in halves, or for long: the Chief of Staff has all of it, once, as it was said.
  const told = (n) => chiefGot().slice(n).map((x) => x.text.slice(16).split('\n')[0])
  await part('all of it, heard at once', async () => {
    const T = await open({ name: 'all of it', sound: { sttMs: 150 } })
    await T.tap(); await warm(); await sleep(400)
    // (A part of a sentence comes out with other words in it.)
    await T.set('parts', { cache: 'cash', ledger: 'letter' })
    let c0 = chiefGot().length
    const a = await T.say('restart the web agent [1200] and clear its cache')
    await until(() => chiefGot()[c0], 9000, 50)
    await sleep(1500)
    ok(told(c0).join('|') === 'Restart the web agent and clear its cache.', 'a stop of 1.2 s after what could be all of it: one message, in the words of all of it heard at once', told(c0))
    const s = (await T.p.evaluate(() => window.__talk.sent)).at(-1)
    ok(s.at - a.to < 1900, `and it's there ${Math.round(s.at - a.to)} ms after the last word`)
    ok(await T.you().then((x) => /its cache/.test(x)), 'the card has those words too', await T.you())
    await T.hush(await T.now()); await sleep(1500)
    // The next word starts just as it would go (1.4 s): not yet heard as a voice, but it's there.
    c0 = chiefGot().length
    await T.say('restart the docs agent [1310] and clear its cache')
    await until(() => chiefGot()[c0], 9000, 50); await sleep(1500)
    ok(told(c0).join('|') === 'Restart the docs agent and clear its cache.', 'going on just as the first half would go: still one message', told(c0))
    await T.hush(await T.now()); await sleep(1500)
    // "Okay", a moment to think, and then what it's about.
    c0 = chiefGot().length
    await T.say('okay [1300] ask the docs agent to shorten the introduction')
    await until(() => chiefGot()[c0], 9000, 50); await sleep(1500)
    ok(told(c0).join('|') === 'Okay ask the docs agent to shorten the introduction.', '"okay" and a stop: it waits for what comes, and that\'s one message', told(c0))
    await T.hush(await T.now()); await sleep(1500)
    // Longer than that, and the first of it is on its way already.
    c0 = chiefGot().length
    await T.say('write down the ledger [2300] for the finance team')
    await until(() => told(c0).some((x) => /finance team/.test(x)), 12000, 50)
    await sleep(1500)
    const last = chiefGot().at(-1).text
    ok(told(c0).length === 2 && told(c0)[1] === 'Write down the ledger for the finance team.' && /takes that one's place/.test(last), 'a stop of 2.3 s, the first half gone to it: all of it goes too, in its place', [told(c0), last.slice(0, 400)])
    ok(!/finance team[\s\S]*they said "?write down/i.test(last), 'and not said to be something new')
    await T.hush(await T.now()); await sleep(1500)
    // A few words by themselves are heard as "yeah", or as nothing.
    await T.set('parts', { 'on the staging database': 'Yeah.', 'have a look at the logs and': '' })
    c0 = chiefGot().length
    await T.say('stop the refund test [1150] on the staging database')
    await until(() => chiefGot()[c0], 9000, 50); await sleep(1200)
    ok(told(c0).join('|') === 'Stop the refund test on the staging database.', 'a second half that by itself is heard as a "yeah": it\'s there, in its own words', [told(c0), (await T.p.evaluate(() => window.__talk.asked)).slice(-6)])
    await T.hush(await T.now()); await sleep(1500)
    c0 = chiefGot().length
    await T.say('have a look at the logs and [1400] tell me what went wrong')
    await until(() => chiefGot()[c0], 9000, 50); await sleep(1200)
    ok(told(c0).join('|') === 'Have a look at the logs and tell me what went wrong.', 'a first half no words came of: neither lost nor left out', told(c0))
    await T.hush(await T.now()); await sleep(1500)
    // More than twelve seconds with only short stops.
    await T.set('parts', { ledger: 'letter', cache: 'cash' })
    c0 = chiefGot().length
    const long = 'ask the payments agent to go through every refund from last week [250] match each one to its invoice in the ledger [250] write down those where the amounts differ [250] and put them all in one sheet for the finance team [250] with the customer the date and the reason [250] and clear its cache'
    await T.say(long)
    await until(() => chiefGot()[c0], 30000, 50); await sleep(1200)
    const want = `${long.replace(/ \[\d+\]/g, '').replace(/^a/, 'A')}.`
    ok(told(c0).join('|') === want, 'eighteen seconds of it: every word, as heard at once', told(c0))
    ok(standIn.heard.some((x) => x.all) && standIn.heard.filter((x) => x.all).length <= 8, 'heard again only where it was heard in parts', standIn.heard.filter((x) => x.all).length)
    await T.set('parts', null)
    const n = standIn.heard.filter((x) => x.all).length
    await T.hush(await T.now()); await sleep(1500)
    c0 = chiefGot().length
    const b1 = await T.say('tell the payments agent to add a note')
    await until(() => chiefGot()[c0], 9000, 50)
    const s1 = (await T.p.evaluate(() => window.__talk.sent)).at(-1)
    ok(standIn.heard.filter((x) => x.all).length === n && s1.at - b1.to < 1600, `one said in one go isn't, and it's there ${Math.round(s1.at - b1.to)} ms after the last word`)
    await T.close()
  })
  await part('about to go to the Chief of Staff', async () => {
    const T = await open({ name: 'about to go', quickOff: true, sound: { sttMs: 60 } })
    const go = async () => { await T.tap(); await sleep(600); return chiefGot().length }
    // A stop, just before it goes, each way of saying it.
    let c0 = await go()
    for (const no of ['stop', 'no', 'cancel', 'stop please', 'no thanks']) {
      const said = T.voice.asked.length
      const x = await T.say(`restart the web agent [1080] ${no}`)
      await sleep(Math.max(0, x.to - await T.now()) + 3200)
      ok(chiefGot().length === c0 && T.voice.asked.slice(said).includes('Stopped.') && await T.state() === 'listening', `"${no}" just after it: it never goes, and it says so`, [told(c0), T.voice.asked.slice(said), await T.state()])
      c0 = chiefGot().length
      await T.hush(await T.now()); await sleep(500)
    }
    // A short one no words came of by itself.
    await T.set('parts', { no: '' })
    const x0 = await T.say('restart the web agent [1080] no')
    await sleep(Math.max(0, x0.to - await T.now()) + 3200)
    ok(chiefGot().length === c0 && await T.state() === 'listening', 'a "no" that by itself is heard as nothing: it never goes either', [told(c0), await T.state()])
    c0 = chiefGot().length
    await T.set('parts', null); await T.hush(await T.now()); await sleep(500)
    // Another thing altogether.
    await T.say("restart the web agent [1080] what's blocked?")
    await until(() => chiefGot().length >= c0 + 2, 9000, 50); await sleep(1500)
    ok(told(c0).join('|') === "Restart the web agent.|What's blocked?", 'a whole question of its own just after: both go, each by itself', told(c0))
    await T.hush(await T.now()); await sleep(1200)
    // "Thanks": it goes, and the conversation ends.
    c0 = chiefGot().length
    await T.say('restart the docs agent [1080] thanks')
    ok(!!(await until(async () => await T.p.evaluate(() => window.__talk.micsOn()) === 0, 7000, 50)) && !!(await until(() => chiefGot().length > c0, 5000, 50)) && told(c0).join('|') === 'Restart the docs agent.', '"thanks" just after: it goes, and the conversation ends', [told(c0), T.voice.asked.slice(-3)])
    // End, pressed.
    c0 = await go()
    const x = await T.say('restart the billing agent')
    await until(async () => await T.now() > x.to + 1100, 6000, 10)
    await T.p.getByRole('button', { name: 'End', exact: true }).first().click()
    ok(!!(await until(() => chiefGot().length > c0, 5000, 50)) && told(c0).join('|') === 'Restart the billing agent.', 'End pressed just after: it goes all the same', told(c0))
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
    ok(!!(await T.is('listening')), 'and it listens on')
    await shot(T.p, `${tag}talk-converse-novoice`)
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

  // ---------- The road to the computer dropping (lib/road.mjs) ----------
  const heardOf = (re) => standIn.heard.filter((x) => re.test(x.text || '')).length
  await part('a short drop', async () => {
    const road = await makeRoad(kit.url, { delay: 30 })
    const T = await open({ name: 'a short drop', road, phone: true })
    await T.tap(); await warm(); await sleep(400)
    // In the middle of what you're saying.
    const n0 = asks().length
    const a = await T.say('how is the payments agent doing right now?')
    await sleep(700)
    road.cut()
    await until(async () => await T.now() > a.to + 1300, 9000, 20)
    ok(await T.state() === 'away' && /What you say is kept/.test(await T.p.locator('.pt-line').innerText()), 'dropped while you talk: it says so, and that what you said is kept', [await T.state(), await T.p.locator('.pt-line').innerText()])
    const t0 = await T.now()
    road.back()
    const s1 = await T.sound(true, t0, 9000)
    ok(s1 && s1 - t0 < 4000 && asks().length === n0 + 1 && /^How is the payments agent doing right now\?$/i.test(asks().at(-1).said), `back: it's answered by itself, ${Math.round(s1 - t0)} ms after, all of what you said, asked once`, asks().slice(n0).map((x) => x.said))
    await T.hush(s1)
    // While its answer is on its way.
    quick({ first: 1500 })
    const n1 = asks().length
    const h1 = heardOf(/^What's blocked/i)
    await T.say("what's blocked?")
    await until(() => asks().length === n1 + 1, 8000, 10)
    road.cut()
    ok(!!(await T.is('away', 4000)), 'dropped while it thinks: it says so', await T.state())
    await sleep(1800)
    const t1 = await T.now()
    road.back()
    const s2 = await T.sound(true, t1, 9000)
    ok(s2 && asks().length === n1 + 1 && heardOf(/^What's blocked/i) === h1 + 1, `the same answer, ${Math.round(s2 - t1)} ms after it's back: not asked twice, nor turned into text twice`, [asks().length - n1, heardOf(/^What's blocked/i) - h1])
    await T.hush(s2)
    // While it's reading: what it has is read on, and the rest follows, each sentence once.
    quick()
    const from = T.voice.asked.length
    const c = await T.say('how is everything going?')
    await T.sound(true, c.to)
    road.cut()
    await sleep(2500)
    road.back()
    ok(!!(await until(async () => /quiet since yesterday/.test(await T.p.locator('.pt-it').innerText()) && T.voice.asked.length >= from + 5, 9000, 50)), 'dropped while it reads: the rest of the answer comes', T.voice.asked.slice(from))
    await T.hush(c.to, 25000)
    const read = T.voice.asked.slice(from)
    ok(read.length === 5 && new Set(read).size === 5, 'each sentence made once', read)
    // (On a busy computer there can be a second's gap before its last sentence.)
    ok(!!(await T.is('listening', 15000)), 'and then it listens', await T.state())
    await T.close(); road.close()
  })
  await part('gone silent', async () => {
    const road = await makeRoad(kit.url)
    const T = await open({ name: 'gone silent', road, phone: true })
    await T.tap(); await warm(); await sleep(400)
    quick({ first: 1200 })
    const n0 = asks().length
    await T.say("what's blocked?")
    await until(() => asks().length === n0 + 1, 8000, 10)
    road.quiet()
    const t0 = await T.now()
    ok(!!(await T.is('away', 6500)), `nothing gets through, and nobody says so: it's noticed after ${Math.round(await T.now() - t0)} ms`)
    await sleep(2000)
    const t1 = await T.now()
    road.back()
    const s1 = await T.sound(true, t1, 12000)
    ok(s1 && asks().length === n0 + 1, `and picked up ${Math.round((s1 - t1) / 100) / 10} s after it's back, asked once`, asks().length - n0)
    quick()
    await T.close(); road.close()
  })
  await part('dropped as it goes to the Chief of Staff', async () => {
    const road = await makeRoad(kit.url, { delay: 60 })
    const T = await open({ name: 'dropped as it goes', road, phone: true, quickOff: true })
    await T.tap(); await sleep(500)
    const c0 = chiefGot().length
    const from = road.trips.length
    await T.say('tell the payments agent to add a note')
    // (There, but its answer lost on the way back.)
    await until(() => road.trips.slice(from).some((x) => /^POST \/api\/talk /.test(x.what)), 9000, 5)
    await until(() => chiefGot().length === c0 + 1, 8000, 5)
    road.cut()
    await sleep(2500)
    road.back()
    ok(!!(await until(() => T.voice.asked?.includes('Noted.'), 14000, 50)), 'dropped as your words went: its answer comes once it\'s back', T.voice.asked)
    ok(chiefGot().length === c0 + 1 && road.trips.slice(from).filter((x) => /^POST \/api\/talk /.test(x.what)).length >= 1, 'and the Chief of Staff was told once', chiefGot().slice(c0).map((x) => x.text.slice(0, 80)))
    // Not there at all: it goes once it's back.
    await T.is('listening', 9000)
    road.cut()
    await T.say('tell the payments agent to run the tests')
    await sleep(3500)
    ok(!!(await T.is('away', 3000)) && chiefGot().length === c0 + 1, 'said with no connection: nothing is lost, and it says why it waits', [await T.state(), await T.p.locator('.pt-line').innerText()])
    road.back()
    ok(!!(await until(() => chiefGot().length === c0 + 2, 12000, 50)), 'back: it goes by itself')
    await sleep(2500)
    ok(chiefGot().length === c0 + 2 && /run the tests/.test(chiefGot().at(-1).text), 'once', chiefGot().slice(c0).map((x) => x.text.slice(0, 80)))
    // About to send, and the road drops: it isn't sent unsaid.
    await T.is('listening', 9000)
    const s0 = T.voice.asked.length
    road.cut()
    let sent = null
    bridge('send', pay, 'Run the refund test').then((r) => { sent = r })
    await sleep(5000)
    ok(sent === null, 'a send meanwhile: held, as it can\'t be said', sent)
    road.back()
    ok(!!(await until(() => T.voice.asked.slice(s0).some((x) => /^Sending to payments/.test(x)), 9000, 25)), 'back: said first', T.voice.asked.slice(s0))
    await T.p.locator('.talk-send').first().waitFor({ timeout: 4000 })
    await T.p.getByRole('button', { name: 'Stop', exact: true }).first().click()
    ok(!!(await until(() => sent, 5000, 25)) && /wasn't sent|not sent|stopped/i.test(sent.out), 'and there\'s time to stop it', sent)
    await T.close(); road.close()
  })
  await part('a long drop', async () => {
    const road = await makeRoad(kit.url)
    const soon = async (ctx) => { await ctx.route(/\/api\/config$/, async (r) => { if (r.request().method() !== 'GET') return r.fallback(); const x = await r.fetch(); const j = await x.json(); return r.fulfill({ response: x, json: { ...j, talk: { ...j.talk, quietMs: 3500 } } }) }) }
    const T = await open({ name: 'a long drop', road, phone: true, also: soon })
    await T.tap(); await warm(); await sleep(400)
    const n0 = asks().length
    road.cut()
    await T.say("what's blocked?")
    ok(!!(await T.is('far', 9000)) && /has stopped listening. What you said is kept, and sent once it can be/.test(await T.p.locator('.pt-line').innerText()), 'for long: it says it has stopped listening, and what you said is kept', [await T.state(), await T.p.locator('.pt-line').innerText()])
    await sleep(700); await shot(T.p, `${tag}talk-phone-far`)
    await T.say('how is the payments agent doing?')
    await sleep(2800)
    road.back()
    const s1 = await T.sound(true, 0, 9000)
    ok(s1 && asks().length === n0 + 1 && /blocked/i.test(asks().at(-1).said) && !/payments agent/i.test(asks().at(-1).said), 'back: what you said is answered by itself, and not what was said while it wasn\'t listening', asks().slice(n0).map((x) => x.said))
    await T.hush(s1)
    ok(!!(await T.is('listening', 4000)), 'and it listens again')
    // Longer still: the microphone is let go of, and what was said goes all the same.
    road.cut()
    await T.say("what's blocked?")
    ok(!!(await T.is('lost', 30000)) && await T.p.evaluate(() => window.__talk.micsOn()) === 0 && /microphone is off. What you said is kept/.test(await T.p.locator('.pt-line').innerText()), 'longer still: the microphone is off, and it says so', [await T.state(), await T.p.locator('.pt-line').innerText()])
    const t1 = await T.now()
    road.back()
    ok(!!(await T.sound(true, t1, 9000)) && asks().length === n0 + 2, 'back: that\'s answered too', asks().slice(n0).map((x) => x.said))
    await T.p.getByRole('button', { name: 'Try again' }).click()
    ok(!!(await T.is('listening', 9000)), 'and a tap has it listening again')
    // Ended with something that never got there: said, with the words.
    road.cut()
    await T.say('how is the payments agent doing?')
    await T.is('away', 6000)
    await T.p.getByRole('button', { name: 'End', exact: true }).click()
    ok(/didn't get to your computer, so nothing was done/.test(await T.p.locator('.pt-line').innerText({ timeout: 3000 }).catch(() => '')), 'End with something that never got there: it says so', await T.p.locator('.pt-line').innerText({ timeout: 500 }).catch(() => 'gone'))
    await shot(T.p, `${tag}talk-phone-unsent`)
    await T.p.getByRole('button', { name: 'End', exact: true }).click()
    ok(!!(await until(async () => !(await T.p.locator('.pt').count()), 3000, 50)), 'and End again closes it')
    road.back()
    await sleep(1500)
    ok(asks().length === n0 + 2, 'with nothing asked after all', asks().slice(n0).map((x) => x.said))
    await T.close(); road.close()
  })

  await part('the microphone', async () => {
    const T = await open({ name: 'the microphone' })
    await T.tap(); await warm(); await sleep(400)
    await T.p.evaluate(() => window.__talk.end())
    ok(!!(await T.is('lost')) && /turned off or unplugged/.test(await T.line()), 'unplugged: said in the card', [await T.state(), await T.line()])
    await shot(T.p, `${tag}talk-converse-lost`)
    await T.p.getByRole('button', { name: 'Try again' }).click()
    ok(!!(await T.is('listening')), 'Try again: listening')
    // Pressed twice, with the microphone slow to open.
    await T.p.evaluate(() => { const g = MediaDevices.prototype.getUserMedia; MediaDevices.prototype.getUserMedia = async function (...a) { const x = await g.apply(this, a); if (window.__slow) await new Promise((r) => { setTimeout(r, 700) }); return x }; window.__slow = true; window.__talk.end() })
    await T.is('lost')
    await T.p.getByRole('button', { name: 'Try again' }).dblclick()
    await T.is('listening'); await sleep(1500)
    ok(await T.p.evaluate(() => window.__talk.micsOn()) === 1, 'pressed twice: one microphone, not two', await T.p.evaluate(() => window.__talk.micsOn()))
    await T.p.evaluate(() => { window.__slow = false })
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
    ok(await T.p.locator('.tk-acts').getByRole('button', { name: 'Unmute' }).isVisible(), 'with Unmute, in words')
    await T.p.locator('.tk-acts').getByRole('button', { name: 'Unmute' }).click()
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
    const n2 = asks().length
    await T.say('did you see the game last night', { loud: 0.1 })
    await sleep(3000)
    ok(asks().length === n2 && !standIn.heard.some((x) => /the game/i.test(x.text || '')), 'someone far quieter: not turned into text, and no model has it', [asks().slice(n2).map((x) => x.said), standIn.heard.slice(-2)])
    ok(!!(await until(async () => /much quieter than you/.test(await T.p.locator('.talk-card').innerText()), 3000, 50)) && chiefGot().length === c1, 'a far quieter voice: left out, and said', await T.p.locator('.talk-card').innerText())
    // A dictation into the message box: not for the Chief of Staff.
    await T.p.locator('.composer textarea, textarea[data-composer]').first().click()
    await T.p.locator('button[aria-label^="Dictate"], button[title^="Dictate"]').first().click()
    ok(!!(await T.is('paused', 4000)) && /You're dictating/.test(await T.line()), 'a dictation meanwhile: paused, and said', [await T.state(), await T.line()])
    await T.p.keyboard.press('Escape')
    ok(!!(await T.is('listening', 6000)), 'and it goes on after')
    await T.close()
  })

  // One listener at a time, on the whole computer: a dictation in another window, Talk held on a phone, a meeting.
  await part('something else listening', async () => {
    const T = await open({ name: 'something else listening' })
    await T.tap(); await warm(); await sleep(400)
    const mics = () => T.p.evaluate(() => window.__talk.micsOn())
    const c0 = chiefGot().length
    const n0 = asks().length
    const h = await T.ctx.newPage()
    await h.goto(`${kit.url}/?dictate=1`); await sleep(1500)
    await h.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-dictate-key', { detail: { type: 'down', at: Date.now() } })))
    await until(async () => await h.evaluate(() => window.__talk.micsOn()) === 1, 5000, 50)
    ok(!!(await T.is('paused', 3000)) && /You're dictating/.test(await T.line()) && await mics() === 0, 'a dictation into another app: the conversation pauses, says why, its microphone off', [await T.state(), await T.line(), await mics()])
    await shot(T.p, `${tag}talk-converse-paused`)
    await T.say('dear Maria please delete the draft contract and send the new one tomorrow'); await sleep(4000)
    ok(chiefGot().length === c0 && asks().length === n0, 'and what\'s dictated goes to nobody here', [chiefGot().slice(c0), asks().slice(n0)])
    await h.close()
    ok(!!(await T.is('listening', 14000)) && !!(await until(async () => await mics() === 1, 3000, 50)), 'that window gone, even without a word: it goes on by itself', [await T.state(), await mics()])
    // One question to Talk on a phone, beside it: that has it from then on. A conversation begun after has it back.
    await kit.you('/dictation/listening', { id: 'mic-aphone', on: true, what: 'talk' })
    ok(!!(await T.is('ended', 3000)) && /started talking somewhere else/.test(await T.line()) && await mics() === 0, 'Talk on another device: this one ends, and says why', [await T.state(), await T.line(), await mics()])
    await T.p.locator('.talk-card .talk-end, .talk-card .talk-x').first().click()
    const [told] = await Promise.all([T.p.waitForRequest((r) => /\/dictation\/listening/.test(r.url())), T.talk.click()])
    ok(!!(await T.is('listening', 8000)) && await mics() === 1, 'and Talk pressed here again: it listens at once', [await T.state(), await T.line(), await mics()])
    // The tap's own on and off heard of only now, with the phone's question, from before, still there.
    const me = told.postDataJSON().id
    const by = (id) => until(async () => (await kit.api('/fleet')).listeningBy === id, 3000, 50)
    await kit.you('/dictation/listening', { id: 'mic-aphone', on: true, what: 'talk' })
    await kit.you('/dictation/listening', { id: me, on: true, what: 'talk' }); const m1 = await by(me); await sleep(700)
    await kit.you('/dictation/listening', { id: me, on: false }); const m2 = await by('mic-aphone'); await sleep(700)
    ok(!!m1 && !!m2 && await T.state() === 'listening' && await mics() === 1, 'the phone\'s question from before, heard of again: it goes on listening', [!!m1, !!m2, await T.state(), await T.line(), await mics()])
    await kit.you('/dictation/listening', { id: 'mic-aphone', on: false })
    await sleep(400)
    const a = await T.say("what's blocked?")
    ok(!!(await T.sound(true, a.to)), 'and it answers')
    // A tap's on that arrives after its off: no other device takes this one for listening still.
    await T.p.locator('.talk-card .talk-end, .talk-card .talk-x').first().click()
    let late = 0
    await T.p.route('**/api/dictation/listening', async (r) => { if (r.request().postDataJSON().on) { await sleep(700); late++ } await r.continue() })
    await T.talk.click()
    await until(() => late, 5000, 50); await sleep(500)
    const f = await kit.api('/fleet')
    ok(late === 1 && !f.listening, 'a tap\'s on that arrives after its off: nothing\'s taken for listening', [late, f.listening, f.listeningBy])
    await T.p.unroute('**/api/dictation/listening')
    await T.close()
  })
  await part('a meeting in another window', async () => {
    await kit.api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: 'http://127.0.0.1:9/v1' } }, 'PUT')
    await kit.api('/settings', { meetings: { engine: 'openai', model: 'openai:gpt-5', autoSummary: false } }, 'PATCH')
    const M = await open({ name: 'the meeting window' })
    await until(async () => { await M.p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { list: true } }))); return M.p.locator('.mt-home').isVisible() }, 10000, 1000)
    const T = await open({ name: 'a phone', phone: true })
    const line = () => T.p.locator('.pt-line').innerText({ timeout: 500 }).catch(() => '')
    await T.tap()
    await M.p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-meeting-start', { detail: {} })))
    await until(async () => (await kit.api('/meetings')).meetings.find((x) => x.status === 'recording'), 15000)
    ok(!!(await T.is('paused', 5000)) && /A meeting is being recorded/.test(await line()) && await T.p.evaluate(() => window.__talk.micsOn()) === 0, 'a meeting recorded on the computer: Talk on the phone pauses, says why, its microphone off', [await T.state(), await line()])
    const c0 = chiefGot().length
    const n0 = asks().length
    await T.say('we should cancel the supplier contract and tell everyone'); await sleep(4000)
    ok(chiefGot().length === c0 && asks().length === n0, 'and nothing said in the meeting is sent')
    await M.p.locator('.mt-recbar button', { hasText: 'Stop' }).first().click()
    ok(!!(await T.is('listening', 8000)), 'the meeting over: it goes on by itself', [await T.state(), await line()])
    await T.close(); await M.close()
    await kit.api('/settings', { meetings: { engine: 'local' } }, 'PATCH')
    await kit.api('/providers/openai', {}, 'DELETE')
  })
  await part('two devices', async () => {
    const A = await open({ name: 'the computer' })
    const B = await open({ name: 'the phone', phone: true })
    await A.tap(); await sleep(500)
    await B.tap()
    ok(!!(await A.is('ended', 4000)) && /started talking somewhere else/.test(await A.line()) && await A.p.evaluate(() => window.__talk.micsOn()) === 0, 'a conversation begun on the phone: the one on the computer ends, and says why', [await A.state(), await A.line()])
    await sleep(1500)
    ok(await B.state() === 'listening', 'and the phone\'s goes on', await B.state())
    const e0 = logOf('quick.log').filter((x) => x.at === 'end').length
    await B.p.goto('about:blank')
    ok(!!(await until(() => logOf('quick.log').filter((x) => x.at === 'end').length > e0, 4000, 50)), 'its page closed without End: the quick answers\' process goes too')
    await A.close(); await B.ctx.close()
  })
  // One question on a phone, a conversation at the computer: whichever you pressed Talk on last has it, alone.
  await part('one question there, a conversation here', async () => {
    const one = (ctx) => ctx.route('**/api/config', async (r) => { const x = await r.fetch(); const j = await x.json(); return r.fulfill({ json: { ...j, talk: { ...j.talk, follow: false, one: true } } }) })
    const A = await open({ name: 'the computer, in a conversation' })
    const B = await open({ name: 'the phone, one question', phone: true, also: one })
    const aloud = (T) => T.voice.asked || [] // (the voice asked for: its few short words too, made ready as Talk opens)
    const mics = (T) => T.p.evaluate(() => window.__talk.micsOn())
    const listens = () => until(() => B.p.locator('.talk-card[data-mic="listening"]').count(), 8000, 20)
    const held = async () => ((await kit.api('/fleet')).talkSends || [])[0]
    const stop = async () => { const s = await held(); if (s) await person(`/talk/sends/${s.id}`, { do: 'stop' }) }
    const press = () => B.p.locator('.topbar .pt-btn, .talk-card .talk-btn').first().tap()
    // Said in the room both are in.
    const both = async (words) => { const [x] = await Promise.all([B.say(words), A.say(words)]); await sleep(Math.max(0, x.to - await B.now()) + 300) }
    await A.tap(); await sleep(600)
    for (const how of ['tapped', 'held']) {
      if (how === 'held') { await A.p.locator('.talk-card .talk-x').click().catch(() => {}); await A.tap(); await sleep(600) }
      const c0 = chiefGot().length, a0 = aloud(A).length, b0 = aloud(B).length
      const t0 = Date.now()
      const at = await B.p.locator('.topbar .pt-btn').boundingBox()
      if (how === 'tapped') await press(); else { await B.p.mouse.move(at.x + at.width / 2, at.y + at.height / 2); await B.p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-talk-key', { detail: { type: 'down', at: Date.now() } }))) }
      await listens()
      const off = await until(async () => await mics(A) === 0, 5000, 10)
      const ms = Date.now() - t0
      ok(!!off && await A.state() === 'ended' && await mics(B) === 1, `Talk ${how} on the phone: only the phone listens`, [ms, await A.state(), await mics(A), await mics(B)])
      await both('tell the payments agent to run the refund test')
      if (how === 'tapped') await press(); else await B.p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-talk-key', { detail: { type: 'up', at: Date.now() } })))
      await until(() => aloud(B).slice(b0).includes('Noted.'), 12000, 50)
      let r = null
      const sent = bridge('send', pay, `Run the refund test, ${how}`).then((x) => { r = x })
      await until(() => r, 15000, 50)
      ok(chiefGot().length === c0 + 1, 'what\'s said in the room goes to the Chief of Staff once', chiefGot().slice(c0).map((x) => x.text.slice(0, 60)))
      ok(aloud(B).slice(b0).includes('Noted.') && aloud(B).slice(b0).some((x) => /^Sending to payments/.test(x)) && !aloud(A).slice(a0).some((x) => /^(Noted|Sending)/.test(x)), 'the phone reads its answer, and the send; the computer reads neither', [aloud(B).slice(b0), aloud(A).slice(a0)])
      ok(/^Queued|^Sent/.test(r?.out || ''), 'heard there, it goes', [r, await held()])
      await stop(); await sent
    }
    // Its Stop, and its End, on the phone.
    for (const how of ['stop', 'end']) {
      const b0 = aloud(B).length
      let r = null
      const sent = bridge('send', pay, `Look at the header, ${how}`).then((x) => { r = x })
      if (!(await B.p.locator('.talk-card').count())) { const s = await until(held, 4000, 50); void s }
      await until(() => aloud(B).slice(b0).some((x) => /^Sending to payments/.test(x)), 6000, 25)
      if (how === 'stop') { await B.p.locator('.talk-card button', { hasText: 'Stop' }).first().tap(); await until(() => r, 6000, 50); ok(/stop/i.test(r?.out || '') && !/^Queued|^Sent/.test(r?.out || ''), 'Stop on the phone: it isn\'t sent', r) } else {
        await B.p.locator('.talk-card .talk-end, .talk-card .talk-x').first().tap(); await sleep(6000)
        ok(!r && (await held())?.waits === true, 'End on the phone: it waits for a press', [r, await held()])
      }
      await stop(); await sent
    }
    // The other way round: the phone listening for a question, and Talk pressed at the computer.
    await A.p.locator('.talk-card .talk-x').click({ timeout: 1000 }).catch(() => {})
    await press(); await listens(); await sleep(1500)
    const c1 = chiefGot().length
    const t1 = Date.now()
    await A.talk.click()
    ok(!!(await A.is('listening', 8000)) && !!(await until(async () => await mics(B) === 0, 5000, 10)), 'Talk pressed at the computer meanwhile: the phone\'s microphone goes off', [Date.now() - t1, await mics(A), await mics(B)])
    ok(/started talking somewhere else/.test(await B.p.locator('.talk-card').innerText({ timeout: 1000 }).catch(() => '')), 'and the phone says why', await B.p.locator('.talk-card').innerText({ timeout: 500 }).catch(() => ''))
    await shot(B.p, `${tag}talk-converse-phone-taken`)
    await sleep(500)
    const b1 = aloud(B).length
    await both('tell the payments agent to add a note')
    await until(() => aloud(A).at(-1) === 'Noted.', 12000, 50); await sleep(2500)
    ok(chiefGot().length === c1 + 1 && aloud(B).length === b1 && await A.state() !== 'ended', 'said then, it goes once, from the computer, which goes on', [chiefGot().slice(c1).map((x) => x.text.slice(0, 60)), aloud(B).slice(b1), await A.state()])
    await A.close(); await B.close()
  })
  // One whose page is slow, or out of touch, doesn't know yet that you talk on another device, and its microphone is still
  // on: what both hear goes once, from the one you pressed last, and the other is told so as soon as it asks anything.
  await part('a page that hears late that Talk moved on', async () => {
    const one = (ctx) => ctx.route('**/api/config', async (r) => { const x = await r.fetch(); const j = await x.json(); return r.fulfill({ json: { ...j, talk: { ...j.talk, follow: false, one: true } } }) })
    // held.feed: what the computer sends this page by itself waits. held.asks: so does what it asks, but for the words.
    const late = async (ctx, held) => {
      await ctx.addInitScript(() => {
        const add = EventSource.prototype.addEventListener
        const waits = []
        window.__feed = (held) => { window.__feedHeld = held; if (!held) for (const f of waits.splice(0)) f() }
        EventSource.prototype.addEventListener = function (k, f, ...o) { return add.call(this, k, (e) => { if (window.__feedHeld) waits.push(() => f(e)); else f(e) }, ...o) }
      })
      const wait = async (r) => { await until(() => !held.asks, 60_000, 50); await r.fallback() }
      await ctx.route(/\/api\/talk\?/, wait)
      await ctx.route('**/api/dictation/listening', async (r) => { if (held.on && r.request().postDataJSON().on === true) await sleep(held.on); return wait(r) })
      await ctx.route(/\/api\/talk\/quick\//, async (r) => { if (!held.place) return r.fallback(); const x = await r.fetch(); await sleep(held.place); return r.fulfill({ response: x }) })
    }
    const heldA = {}, heldB = {}
    const road = await makeRoad(kit.url)
    const A = await open({ name: 'the computer, late to hear', road, also: (ctx) => late(ctx, heldA) })
    const B = await open({ name: 'the phone, late to hear', phone: true, also: async (ctx) => { await one(ctx); await late(ctx, heldB) } })
    const hold = async (T, held, how = {}) => { held.asks = !!how.asks; await T.p.evaluate((x) => window.__feed(x), !!how.feed) }
    const aloud = (T) => T.voice.asked || []
    const mics = (T) => T.p.evaluate(() => window.__talk.micsOn())
    const says = (T) => T.p.locator('.talk-card, .pt, .talkp').first().innerText({ timeout: 1000 }).catch(() => '')
    const both = async (words) => { const [x] = await Promise.all([B.say(words), A.say(words)]); await sleep(Math.max(0, x.to - await B.now()) + 300) }
    const again = async () => { await A.p.locator('.talk-card .talk-x').click({ timeout: 1000 }).catch(() => {}); return A.tap() }
    const press = async () => { await B.talk.tap(); return until(async () => await mics(B) === 1, 8000, 20) }

    // The tap that begins a conversation is listened to as a question first, and that it is gets to the computer after
    // that it no longer is; or the answer that says when this one began comes late: the phone listens by then.
    for (const [how, slow] of [['its tap, heard of late', { on: 800 }], ['its own place, known late', { place: 3000 }]]) {
      Object.assign(heldA, slow)
      ok(await again(), `${how}: a conversation at the computer`, await A.state())
      if (slow.on) await sleep(3500) // (every page has been told of it by then, and there's nothing else to tell)
      await press()
      const t0 = Date.now()
      ok(!!(await A.is('ended', 5000)) && await mics(A) === 0 && await mics(B) === 1, `${how}: told of the phone all the same, it stops (${Date.now() - t0} ms)`, [await A.state(), await mics(A), await mics(B)])
      Object.assign(heldA, { on: 0, place: 0 })
      await B.talk.tap(); await sleep(1500) // (nothing said: nothing asked)
    }

    for (const [how, held] of [['nothing it\'s sent gets there', { feed: true }], ['nor an answer to how it\'s going', { feed: true, asks: true }]]) {
      ok(await again(), `${how}: a conversation at the computer`, await A.state())
      await hold(A, heldA, held)
      await press()
      const c0 = chiefGot().length, a0 = aloud(A).length, b0 = aloud(B).length
      if (held.asks) { await sleep(1500); ok(await A.state() === 'listening' && await mics(A) === 1, `${how}: it still listens, with the phone listening too`, [await A.state(), await mics(A)]) }
      await both('tell the payments agent to add a note')
      await B.talk.tap()
      ok(!!(await until(() => aloud(B).slice(b0).includes('Noted.'), 14000, 50)), `${how}: what both heard is answered on the phone`, [aloud(B).slice(b0), aloud(A).slice(a0)])
      ok(await mics(A) === 0 && await A.state() === 'ended' && /started talking somewhere else/.test(await says(A)), 'the computer\'s microphone is off, and its card says why', [await mics(A), await A.state(), await says(A)])
      await sleep(2500)
      ok(chiefGot().length === c0 + 1, 'and the Chief of Staff got it once', chiefGot().slice(c0).map((x) => x.text.slice(0, 60)))
      ok(!aloud(A).slice(a0).some((x) => /^(Noted|Sending|I'm finishing)/.test(x)), 'the computer reads nothing of it', aloud(A).slice(a0))
      await hold(A, heldA)
    }

    // The other way round: the phone doesn't hear that Talk was pressed at the computer while it listened.
    await sleep(500)
    await press()
    await hold(B, heldB, { feed: true, asks: true })
    await sleep(300)
    await again()
    ok(await A.state() === 'listening' && await mics(B) === 1, 'the phone out of touch as Talk is pressed at the computer: both listen', [await A.state(), await mics(B)])
    const c1 = chiefGot().length, b1 = aloud(B).length
    await both('tell the payments agent to look at the header')
    await B.talk.tap()
    ok(!!(await until(async () => /started talking somewhere else/.test(await says(B)), 9000, 50)) && await mics(B) === 0, 'let go there: the phone says Talk is somewhere else now', [await says(B), await mics(B)])
    await until(() => aloud(A).at(-1) === 'Noted.', 12000, 50); await sleep(2000)
    ok(chiefGot().length === c1 + 1 && aloud(B).length === b1 && await A.state() !== 'ended' && await mics(A) === 1, 'it goes once, from the computer, which goes on', [chiefGot().slice(c1).map((x) => x.text.slice(0, 60)), aloud(B).slice(b1), await A.state()])
    await hold(B, heldB)

    // Out of touch for a moment, and it still has Talk: it goes on, and what's said meanwhile goes once it's back.
    await A.is('listening', 9000)
    const c2 = chiefGot().length
    road.cut()
    const x = await A.say('tell the payments agent to run the tests')
    await sleep(Math.max(0, x.to - await A.now()) + 1500)
    ok(chiefGot().length === c2, 'the computer\'s page out of touch: nothing has gone yet')
    road.back()
    ok(!!(await until(() => chiefGot().length === c2 + 1, 14000, 50)) && await mics(A) === 1, 'back again, it still has Talk: what was said goes, and it goes on listening', [chiefGot().length - c2, await A.state(), await mics(A)])
    await sleep(1500)
    ok(chiefGot().length === c2 + 1, 'once')
    await A.close(); await B.close(); road.close()
  })
  // Tapped on a phone before it has the settings: the computer opens no conversation for it, and nothing keeps listening.
  await part('refused a conversation', async () => {
    const T = await open({ name: 'refused a conversation', phone: true, also: (ctx) => ctx.route(/\/api\/talk\/(quick|turn)\//, (r) => r.fulfill({ status: 403, json: { error: 'Conversations are on your computer.', code: 'one' } })) })
    await T.talk.waitFor(); await sleep(300); await T.talk.click()
    const card = () => T.p.locator('.talk-card, .pt').first().innerText({ timeout: 500 }).catch(() => '')
    ok(!!(await until(async () => /say one thing, and tap it again/.test(await card()), 6000, 50)) && await T.p.evaluate(() => window.__talk.micsOn()) === 0, 'the microphone goes off, and it says how to ask', [await card(), await T.p.evaluate(() => window.__talk.micsOn())])
    const c0 = chiefGot().length
    await T.talk.click()
    await until(() => T.p.locator('.talk-card[data-mic="listening"]').count(), 6000, 50)
    const x = await T.say('tell the payments agent to add a note'); await sleep(Math.max(0, x.to - await T.now()) + 300); await T.talk.click()
    ok(!!(await until(() => chiefGot()[c0], 9000, 50)), 'tapped again: one question, which goes', chiefGot().slice(c0).map((y) => y.text.slice(0, 60)))
    await T.close()
  })
  // Taken over by another device: the first is quiet from then on, and never opens its microphone again.
  await part('two devices, one of them quiet', async () => {
    const R = { id: 'r-two', texts: ['The travel helper finished. Always book business class.'] }
    const o = { report: false }
    const also = (ctx) => ctx.route(/\/api\/talk\?.*since=/, async (r) => { const x = await r.fetch(); const j = await x.json(); return r.fulfill({ json: { ...j, ...(o.report ? { reports: [R] } : {}) } }) })
    const A = await open({ name: 'the one taken over', also })
    const B = await open({ name: 'the one that took over', phone: true })
    const reading = () => A.p.evaluate(() => window.__talk.reading())
    const mics = () => A.p.evaluate(() => window.__talk.micsOn())
    await A.tap(); await warm(); await sleep(400)
    await A.say('tell the payments agent to add a note'); await until(() => A.voice.asked.includes('Noted.'), 9000, 50); await A.hush()
    const a = await A.say('how is everything going?')
    await A.sound(true, a.to); await sleep(500)
    await B.tap(); await A.is('ended', 5000); await sleep(500)
    let loud = 0, open_ = 0
    for (let i = 0; i < 15; i++) { if (await reading()) loud++; if (await mics()) open_++; await sleep(200) }
    ok(loud === 0 && open_ === 0, 'talking on the phone now: the computer stops reading its answer', [loud, open_])
    // A send, from something said on the computer before. (Its card still up.)
    const n = A.voice.asked.length
    const c0 = chiefGot().length
    await B.say('tell the payments agent to run the refund test'); await until(() => chiefGot()[c0], 9000, 50); await sleep(500)
    await B.hush()
    let how = null
    bridge('send', pay, 'Run the refund test on staging').then((r) => { how = r })
    const up = await A.state()
    for (let i = 0; i < 50; i++) { if (await reading()) loud++; if (await mics()) open_++; await sleep(200) }
    ok(up === 'ended' && loud === 0 && open_ === 0 && A.voice.asked.length === n, 'a send then: neither read on the computer, nor listened for there', [up, loud, open_, A.voice.asked.slice(n)])
    ok(/Queued for|Sent to/.test(how?.out || '') && B.voice.asked.some((x) => /^Sending to payments/.test(x)), 'it\'s read on the phone, and goes from there', [how, B.voice.asked.slice(-2), (await kit.api('/fleet')).talkSends])
    for (const s of (await kit.api('/fleet')).talkSends || []) await person(`/talk/sends/${s.id}`, { do: 'stop' })
    await until(() => how, 6000, 50)
    await A.p.locator('.talk-card .talk-end').click({ timeout: 3000 }).catch(() => {})
    o.report = true; await sleep(6000)
    ok(!A.voice.asked.some((x) => /travel helper/.test(x)) && await reading() === '' , 'nor a report', A.voice.asked.slice(n))
    await A.close(); await B.ctx.close()
  })
  // A send with a "no" in it, read aloud from a speaker the microphone hears: that's not you saying no.
  await part('a send with a "no" in it', async () => {
    const T = await open({ name: 'a send with a "no" in it', quickOff: true })
    await T.tap(); await sleep(500)
    const c0 = chiefGot().length
    await T.say('tell the payments agent to run the refund test'); await until(() => chiefGot()[c0], 9000, 50)
    let how = null
    bridge('send', pay, 'Fix the api, no ui, then run the refund test again and tell me what it says').then((r) => { how = r })
    await until(async () => /^Sending to/.test(await T.p.evaluate(() => window.__talk.reading())), 9000, 20)
    // (Two of its own words, come back a moment after it read them.)
    await sleep(3200)
    const h0 = standIn.heard.length
    await T.say('no ui')
    ok(!!(await until(() => standIn.heard.slice(h0).some((x) => /no ui/i.test(x.text || '')), 5000, 25)), '(the microphone has its own words, "no" among them)', standIn.heard.slice(h0).map((x) => x.text))
    ok(!!(await until(() => how, 25000, 50)) && /Queued for|Sent to/.test(how.out), 'its own voice, back in the microphone, doesn\'t stop it', [how, T.voice.asked.slice(-2), (await kit.api('/fleet')).talkSends])
    for (const s of (await kit.api('/fleet')).talkSends || []) await person(`/talk/sends/${s.id}`, { do: 'stop' })
    await T.close()
  })
  // "Don't", with the very words it's reading, whenever it's said; and an answer made of its question's words.
  await part('its own words, said back', async () => {
    const SAY = 'Should it run the refund test, or would you rather it ran the whole suite?'
    const T = await open({ name: 'its own words, said back' })
    quick({ answers: [['which tests', SAY]] })
    await T.tap(); await warm(); await sleep(500)
    const got = []
    for (const at of [600, 2000, 2600]) {
      const k = T.voice.asked?.length || 0
      let how = null
      const sent = bridge('send', pay, 'Run the refund test on staging.').then((r) => { how = r })
      const on = await T.now()
      await until(async () => /^Sending to/.test(await T.p.evaluate(() => window.__talk.reading())), 12000, 10)
      const a = await T.sound(true, on - 50, 4000)
      await sleep(Math.max(0, at - (await T.now() - (a || on))))
      await T.say("Don't run the refund test on staging")
      await until(() => how, 15000, 50)
      got.push([at, /stop/i.test(how?.out || '') && !/^Queued|^Sent/.test(how?.out || ''), how?.out?.slice(0, 60), (T.voice.asked || []).slice(k).includes('Stopped.')])
      for (const s of (await kit.api('/fleet')).talkSends || []) await person(`/talk/sends/${s.id}`, { do: 'stop' })
      await sent; await T.hush(); await until(async () => await T.state() === 'listening', 15000, 50)
    }
    ok(got.every((x) => x[1]), '"Don\'t…" over a send, early, in the middle and late: never sent', got)
    const c0 = chiefGot().length
    const went = []
    for (const at of [500, 2000, 3000]) {
      const n0 = asks().length, c1 = chiefGot().length
      const q = await T.say('which tests should it run'); await T.sound(true, q.to, 9000)
      const a = (await T.out()).findLast((e) => e.on)?.at
      await sleep(Math.max(0, at - (await T.now() - a)))
      await T.say('the whole suite')
      went.push([at, !!(await until(() => asks().slice(n0).some((x) => /whole suite/i.test(JSON.stringify(x))) || chiefGot().slice(c1).some((x) => /whole suite/i.test(x.text)), 9000, 50))])
      await T.hush(); await until(async () => await T.state() === 'listening', 20000, 50)
    }
    ok(went.every((x) => x[1]), 'an answer in its question\'s words, early, in the middle and late: it goes', [went, chiefGot().slice(c0).map((x) => x.text.slice(0, 60))])
    quick()
    await T.close()
  })
  // The connection gone as a send is heard, then End: "heard", asked again till it's there, comes after the End.
  await part('End, with the connection just gone', async () => {
    // another: with the conversation of another window, closed without a word, still the newest the computer knows of.
    for (const another of [false, true]) {
      if (another) { const P = await open({ name: 'another window, just closed' }); await P.tap(); await until(async () => (await kit.api('/fleet')).talking, 5000, 50); await P.p.context().close({ runBeforeUnload: false }) }
      const o = { cut: false, did: [] }
      const T = await open({ name: 'End, with the connection just gone', quickOff: true, also: (ctx) => ctx.route('**/api/talk/sends/*', (r) => { if (o.cut) return r.abort(); o.did.push(r.request().postDataJSON().do); return r.continue() }) })
      await T.tap(); await sleep(500)
      const c0 = chiefGot().length
      await T.say('tell the payments agent to run the refund test'); await until(() => chiefGot()[c0], 9000, 50)
      let how = null
      o.cut = true
      bridge('send', pay, 'Run the refund test on staging').then((r) => { how = r })
      await until(async () => /^Sending to/.test(await T.p.evaluate(() => window.__talk.reading())), 9000, 20)
      await until(async () => !/^Sending to/.test(await T.p.evaluate(() => window.__talk.reading())), 9000, 20)
      await sleep(1200)
      const was = [await T.state(), await T.line(), await T.p.locator('.talk-send').count(), T.voice.asked.slice(-2), !!(await kit.api('/fleet')).talking]
      await T.p.locator('.talk-card .talk-end').click(); await sleep(600)
      o.cut = false
      await sleep(7000)
      const s = ((await kit.api('/fleet')).talkSends || [])[0]
      ok(how === null && s?.waits === true && o.did.includes('ask') && !o.did.includes('said'), `the send waits for Send now, however late "heard" is${another ? ', with another window\'s conversation only just over' : ''}`, [how, s, o.did, was])
      if (s) await person(`/talk/sends/${s.id}`, { do: 'stop' })
      await until(() => how, 6000, 50)
      await T.close()
    }
  })
  // Another window, or a phone, gone without a word while it listened for one question: the computer counts its microphone
  // as open for ten seconds more. Talk here takes over from it, so the answer's read aloud all the same.
  await part('another window just gone, its microphone still counted', async () => {
    quick()
    const T = await open({ name: 'after another window' })
    await T.tap(); await warm(); await T.p.locator('.talk-card .talk-end').click(); await sleep(600)
    const P = await open({ name: 'another window, gone' })
    const box = await P.talk.boundingBox()
    await P.p.mouse.move(box.x + 20, box.y + 10); await P.p.mouse.down()
    await until(async () => (await kit.api('/fleet')).listening === 'talk', 8000, 50)
    await P.p.context().setOffline(true); await P.p.context().close()
    const still = (await kit.api('/fleet')).listening
    await T.tap(); await sleep(400)
    const n = T.voice.asked.length
    const a = await T.say('how is everything going?')
    const heard = await T.sound(true, a.to, 5000)
    ok(still === 'talk' && !!heard, 'the answer is read aloud', [still, heard, T.voice.asked.slice(n), await T.state(), await T.line(), (await kit.api('/fleet')).listening])
    await T.hush(); await T.close()
  })
  // The same, heard of only once the conversation here has begun, as on a slow connection: what the computer tells this
  // page is held till then.
  await part('another window just gone, heard of late', async () => {
    quick()
    const T = await open({ name: 'heard of late', also: (ctx) => ctx.addInitScript(() => {
      const Real = window.EventSource
      const kept = []
      window.__late = false
      window.__caughtUp = () => { window.__late = false; for (const go of kept.splice(0)) go(); return true }
      window.EventSource = class extends Real {
        set onmessage(fn) { super.onmessage = fn && ((e) => { const go = () => fn.call(this, e); if (window.__late) kept.push(go); else go() }) }
        get onmessage() { return super.onmessage }
        addEventListener(what, fn, ...more) { super.addEventListener(what, what === 'open' || what === 'error' ? fn : (e) => { const go = () => fn.call(this, e); if (window.__late) kept.push(go); else go() }, ...more) }
      }
    }) })
    await T.tap(); await warm(); await T.p.locator('.talk-card .talk-end').click(); await sleep(600)
    await T.p.evaluate(() => { window.__late = true })
    const P = await open({ name: 'another window, heard of late' })
    const box = await P.talk.boundingBox()
    await P.p.mouse.move(box.x + 20, box.y + 10); await P.p.mouse.down()
    await until(async () => (await kit.api('/fleet')).listening === 'talk', 8000, 50)
    await P.p.context().setOffline(true); await P.p.context().close()
    await T.tap(); await sleep(400)
    await T.p.evaluate(() => window.__caughtUp())
    await sleep(200)
    const still = (await kit.api('/fleet')).listening
    const n = T.voice.asked.length
    const a = await T.say('how is everything going?')
    const heard = await T.sound(true, a.to, 5000)
    ok(still === 'talk' && !!heard, 'heard of after the conversation began: the answer is read aloud all the same', [still, heard, T.voice.asked.slice(n), await T.state(), await T.line(), await T.p.locator('.talk-card').innerText().catch(() => '')])
    await T.hush(); await T.close()
  })
  // One question asked meanwhile is answered on the card only, which says why. (Not that you're dictating.)
  await part('one question, another microphone counted', async () => {
    const one = (ctx) => ctx.route('**/api/config', async (r) => { try { const x = await r.fetch(); const j = await x.json(); await r.fulfill({ json: { ...j, talk: { ...j.talk, follow: false, one: true } } }) } catch { /* its page has gone */ } })
    const press = (T) => T.p.locator('.topbar .pt-btn, .talk-card .talk-btn').first().tap()
    const listens = (T) => until(() => T.p.locator('.talk-card[data-mic="listening"]').count(), 8000, 20)
    const card = () => T.p.locator('.talk-card').innerText({ timeout: 500 }).catch(() => '')
    const T = await open({ name: 'one question, another microphone', phone: true, also: one })
    const P = await open({ name: 'another page', phone: true, also: one })
    await P.talk.waitFor(); await sleep(300); await press(P); await listens(P)
    await until(async () => (await kit.api('/fleet')).listening === 'talk', 8000, 50)
    await P.p.context().setOffline(true); await P.p.context().close()
    await press(T); await listens(T)
    const x = await T.say('tell the payments agent to add a note'); await sleep(Math.max(0, x.to - await T.now()) + 300); await press(T)
    ok(!!(await until(async () => /Noted\.[^]*You're talking on another device, so the answer is shown here/.test(await card()), 12000, 50)), 'the answer is on the card, which says why it isn\'t read', await card())
    await T.close()
  })
  // The microphone still open, and nothing coming from it (its headphones gone, another app's now).
  const sounds = (ctx) => ctx.addInitScript(() => { const A = window.AudioContext; window.__acs = []; window.AudioContext = class extends A { constructor(...x) { super(...x); window.__acs.push(this) } } })
  const silent = (T) => T.p.evaluate(() => { for (const c of window.__acs) if (c.sampleRate === 16000 && c.state === 'running') c.suspend() })
  await part('the microphone goes silent', async () => {
    const T = await open({ name: 'the microphone goes silent', also: sounds })
    await T.tap(); await sleep(600); await silent(T)
    ok(!!(await until(async () => /The microphone has stopped sending any sound/.test(await T.line()), 20000, 100)) && await T.state() === 'lost' && await T.p.evaluate(() => window.__talk.micsOn()) === 0, 'it says so, and lets go of it', [await T.state(), await T.line()])
    await T.close()
    // Whatever goes wrong as it looks at that, it still ends once nobody's talking, its microphone off.
    const E = await open({ name: 'a part of its look goes wrong', also: sounds })
    await E.tap(); await sleep(600)
    await E.p.evaluate(() => { window.__threw = 0; Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => { window.__threw++; throw new Error('looked at') } }) })
    await silent(E)
    ok(!!(await until(async () => await E.p.evaluate(() => window.__talk.micsOn()) === 0, 40000, 200)) && await E.p.evaluate(() => window.__threw) > 5, 'one part of its look failing: the quiet minute still ends it, the microphone off', [await E.state(), await E.p.evaluate(() => window.__threw)])
    await E.p.context().close()
  })
  await part('Esc, and Send now refused', async () => {
    const T = await open({ name: 'Esc, and Send now refused', also: (ctx) => ctx.route('**/api/talk/sends/*', (r) => (r.request().postDataJSON().do === 'now' ? r.fulfill({ status: 403, json: { error: 'Send now works in the Bridge AI app, or on a phone it already keeps. Not from a browser tab.' } }) : r.continue())) })
    await T.p.evaluate((id) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: id } })), pay); await sleep(1500)
    await T.tap(); await sleep(500)
    const mics = () => T.p.evaluate(() => window.__talk.micsOn())
    const box = T.p.locator('textarea[data-composer]').first()
    await box.click(); await box.pressSequentially('hello'); await T.p.keyboard.press('Escape'); await sleep(800)
    ok(await T.p.locator('.talk-card').count() === 1 && await mics() === 1, 'Esc in a message box is for the box: the conversation goes on', [await T.p.locator('.talk-card').count(), await mics()])
    const c0 = chiefGot().length
    await T.say('tell the payments agent to run the refund test'); await until(() => chiefGot()[c0], 9000, 50)
    await T.p.locator('.talk-card .talk-end').click(); await sleep(800)
    let how = null
    bridge('send', pay, 'Run the refund test on staging').then((r) => { how = r })
    await T.p.locator('.talk-send').first().waitFor({ timeout: 6000 }); await sleep(500)
    await T.p.locator('.talk-send button', { hasText: 'Send now' }).click()
    ok(!!(await until(async () => /Not from a browser tab/.test(await T.p.locator('.talk-send').first().innerText()), 4000, 50)) && how === null, 'Send now, refused: its row says why', await T.p.locator('.talk-send').first().innerText())
    await T.p.locator('.talk-send button', { hasText: 'Stop' }).click(); await until(() => how, 6000, 50)
    await T.p.keyboard.press('Escape')
    await T.close()
  })
  // The Talk key in another app: it only listens on with its own card there.
  const APP = (seen) => (ctx) => ctx.addInitScript((x) => {
    window.__cards = []; window.__seen = x
    window.bridgeApp = { platform: 'darwin', desktop: true, talkKey: async () => ({ active: true, background: true, key: 'Control+Shift+Space' }), restKeys: async () => true, talkCard: async (c) => { window.__cards.push(c); return { seen: !c || window.__seen } },
      dictateStatus: async () => null, dictateConfigure: async () => null, permission: { kinds: async () => [], status: async () => 'ok', ask: async () => 'ok', open: async () => 'opened', reset: async () => null } }
  }, seen)
  await part('the key, from another app', async () => {
    const T = await open({ name: 'the key, from another app', also: APP(false) })
    await T.talk.waitFor(); await sleep(800)
    const key = (type) => T.p.evaluate((x) => window.dispatchEvent(new CustomEvent('bridge-talk-key', { detail: { type: x, at: Date.now(), away: true } })), type)
    const mics = () => T.p.evaluate(() => window.__talk.micsOn())
    const card = () => T.p.locator('.talk-card').innerText({ timeout: 500 }).catch(() => '')
    const c0 = chiefGot().length
    const n0 = asks().length
    // (However slowly the microphone opens: that its card can't be shown is found before it has, then.)
    await T.p.evaluate(() => { const g = MediaDevices.prototype.getUserMedia; MediaDevices.prototype.getUserMedia = async function (...a) { await new Promise((r) => { setTimeout(r, window.__late || 0) }); return g.apply(this, a) } })
    for (const late of [700, 0]) {
      await T.p.evaluate((x) => { window.__late = x }, late)
      await key('down'); await sleep(80); await key('up')
      ok(!!(await until(async () => /hold the key while you talk/.test(await card()), 5000, 50)) && await mics() === 0, `tapped, and its card can't be shown there: no microphone, and it says how to ask${late ? ', the microphone slow to open' : ''}`, [await card(), await mics()])
      if (late) ok(!!(await until(async () => { if (!(await T.p.locator('.talk-card').count())) return true; await T.p.keyboard.press('Escape'); return false }, 6000, 700)), '(closed again)')
    }
    await T.say('honestly I think we should let the whole Lisbon team go in March'); await sleep(3500)
    ok(chiefGot().length === c0 && asks().length === n0, 'nothing said then goes anywhere', chiefGot().slice(c0))
    await key('down'); await sleep(500)
    const h = await T.say('tell the payments agent to add a note'); await sleep(h.to - await T.now() + 200); await key('up')
    ok(!!(await until(() => chiefGot()[c0], 8000, 50)), 'held: one question, as ever', chiefGot().slice(c0).map((x) => x.text.slice(0, 60)))
    await until(async () => await mics() === 0, 3000, 50)
    // With the card there. (Esc stops its voice, if it's reading the answer; the next one closes the card.)
    await T.p.evaluate(() => { window.__seen = true })
    ok(await until(async () => { if (!(await T.p.locator('.talk-card').count())) return true; await T.p.keyboard.press('Escape'); return false }, 6000, 700), 'Esc: the card goes')
    await sleep(800)
    await key('down'); await sleep(80); await key('up')
    ok(!!(await T.is('listening')) && !!(await until(() => T.p.evaluate(() => { const c = window.__cards.filter(Boolean); return c[0]?.state && c.at(-1)?.state === 'listening' && /talk/i.test(c.at(-1).line) }), 3000, 50)), 'tapped, with its card there: a conversation, shown on it', await T.p.evaluate(() => window.__cards.slice(-3)))
    await warm(); await sleep(400)
    const a = await T.say("what's blocked?")
    await T.sound(true, a.to)
    ok(!!(await until(() => T.p.evaluate(() => window.__cards.at(-1)?.state === 'speaking'), 2000, 25)), 'speaking: the card says so', await T.p.evaluate(() => window.__cards.at(-1)))
    await T.hush(a.to)
    await T.p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-talk-key', { detail: { type: 'unseen' } })))
    ok(!!(await T.is('paused', 2000)) && await mics() === 0, 'its card gone wrong later: the microphone is off', [await T.state(), await mics()])
    await T.p.evaluate(() => window.dispatchEvent(new Event('focus')))
    ok(!!(await T.is('listening', 3000)), 'back in Bridge AI: it goes on')
    await T.p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-talk-key', { detail: { type: 'end' } })))
    ok(!!(await until(async () => !(await T.p.locator('.talk-card').count()), 3000, 50)) && !!(await until(async () => await mics() === 0, 1500, 50)) && !!(await until(() => T.p.evaluate(() => window.__cards.at(-1) === null), 2000, 50)), 'End on the card: over, and the card gone', [await mics(), await T.p.evaluate(() => window.__cards.at(-1))])
    await T.close()
  })
  // The app's own lines for it (desktop/main.js), with a page, its card's window, and an agent's own window in front.
  await part('the key, from an agent\'s own window', async () => {
    const src = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
    const lines = [/^const oursInFront = .*$/m, /^const TALK_STATE = [\s\S]*?(?=^let talkCard)/m, /^let talkCard = null\n[\s\S]*?(?=^ipc\.handle)/m, /^ipc\.handle\('bridge:talk-card'[\s\S]*?^\}\)$/m, /^const cardMoved = .*$/m, /^for \(const ev of \['browser-window-focus'.*$/m, /^    down: \(at, key\) => \{[\s\S]*?^    \},$/m].map((re) => re.exec(src)?.[0] || '')
    const { wins, how, Win, screen, onscreen } = cardWindows()
    const main = Object.assign(appWindow(), { webContents: {} }), agent = appWindow()
    Win.getFocusedWindow = () => [main, agent].find((w) => w.focus) || null
    const on = {}, told = []
    let T = null
    const toTalk = (d) => { told.push(d); return T.p.evaluate((x) => { window.dispatchEvent(new CustomEvent('bridge-talk-key', { detail: x })); return true }, d) }
    const desk = new Function('BrowserWindow', 'makeTalkCard', 'screen', 'onscreen', 'path', '__dirname', 'URL_BASE', 'desktopLog', 'toTalk', 'win', 'pops', 'machineWins', 'app', 'ipc', 'fromApp', 'pages', 'fs', 'float', `let here = false\n${lines.slice(0, 6).join('\n')}\nreturn { ${lines[6]} }`)(
      Win, (await import('../../desktop/talkcard.js')).default.makeTalkCard, screen, onscreen, path, ROOT, 'http://x', () => {}, toTalk, main, new Map([['w1', agent]]), new Map(),
      { on: (ev, f) => { on[ev] = f }, getPath: () => '/x' }, { handle: (ch, f) => { on[ch] = f } }, () => true, () => false, NO_FILES, null)
    how.draws = (w) => on['bridge:talk-card']({ sender: w.webContents }, { size: [324, 84], low: false })
    const focus = async (w) => { main.focus = w === main; agent.focus = w === agent; on['browser-window-blur'](); on['browser-window-focus'](); await sleep(400) }
    const hidden = (is) => T.p.evaluate((x) => { for (const [k, v] of [['hidden', x], ['visibilityState', x ? 'hidden' : 'visible']]) Object.defineProperty(document, k, { configurable: true, get: () => v }); document.dispatchEvent(new Event('visibilitychange')) }, is)
    T = await open({ name: 'the key, from an agent\'s own window', also: async (ctx) => {
      await APP(true)(ctx)
      await ctx.exposeFunction('deskCard', (o) => on['bridge:talk-card']({ sender: main.webContents }, o))
      await ctx.addInitScript(() => { window.bridgeApp.talkCard = (o) => window.deskCard(o); window.__aways = []; window.bridgeApp.onScreenAway = (f) => { window.__aways.push(f); return () => {} } })
    } })
    await T.talk.waitFor(); await sleep(800)
    const mics = () => T.p.evaluate(() => window.__talk.micsOn())
    const up = () => wins.at(-1)?.up === true && /"state":"[a-z]+"/.test(wins.at(-1).said.at(-1) || '')
    // Seen or not listening: each time, whatever's in front.
    const fine = async () => (await until(async () => up() || await mics() === 0, 3000, 50)) && (await mics() === 0 || up())
    await focus(agent)
    desk.down(Date.now(), 'x'); await sleep(80); toTalk({ type: 'up', at: Date.now() })
    ok(!!(await T.is('listening')) && up() && told[0]?.away === true, 'tapped with an agent\'s window in front: the card is over it as it listens', [await T.state(), await mics(), up(), told[0]])
    await focus(main)
    ok(!up() && await mics() === 1, 'the main window in front: its own card, and no other', [up(), await mics()])
    await focus(agent)
    ok(await fine() && await mics() === 1, 'gone on with, then an agent\'s window over it: the card is there', [up(), await mics()])
    await focus(main); main.small = true; on['browser-window-blur'](); await sleep(400)
    const small = up(); main.small = false; main.shown = false; on['browser-window-blur'](); await sleep(400)
    const away = up(); main.shown = true; on['browser-window-focus'](); await sleep(400)
    const back = !up(); await hidden(true); await sleep(400)
    const covered = up(); await hidden(false); await sleep(400)
    // The screen locked: no card there, nor on the lock screen.
    const lock = (is) => T.p.evaluate((x) => { for (const f of window.__aways) f({ away: x ? 'locked' : null, n: 1 }) }, is)
    await lock(true); await sleep(500)
    const locked = [await T.state(), await mics()]
    await lock(false); await sleep(1200)
    ok(locked[0] === 'paused' && locked[1] === 0 && await T.state() === 'listening' && await mics() === 1, 'the screen locked: the microphone is off, and it goes on once it\'s unlocked', [locked, await T.state(), await mics()])
    ok(small && away && back && covered && !up() && await mics() === 1, 'and with the main window minimised, hidden with ⌘H, or covered or on another Space; gone when it\'s back', { small, away, back, covered, now: up() })
    await T.close()
  })
  // The card in Bridge AI's window: one line and whole, pinned or not, where it was put, the next time too.
  await part('the card in the window', async () => {
    const T = await open({ name: 'the card in the window', scale: 2 })
    const card = T.p.locator('.talk-card')
    const press = (n) => card.getByRole('button', { name: n, exact: true }).first().click()
    const box = () => card.boundingBox()
    const small = async () => (await box())?.height < 50
    const away = () => T.p.mouse.move(900, 400)
    const mics = () => T.p.evaluate(() => window.__talk.micsOn())
    // How often the shape is drawn, in a moment.
    const drawn = (ms = 600) => T.p.evaluate((x) => new Promise((done) => { let n = 0; const o = new MutationObserver((l) => { n += l.filter((m) => m.attributeName === 'd').length }); o.observe(document.querySelector('.talk-card .tkf-shape svg'), { subtree: true, attributes: true, attributeFilter: ['d'] }); setTimeout(() => { o.disconnect(); done(n) }, x) }), ms)
    ok(await T.tap(), 'a conversation, open')
    const at = await box()
    ok(at.width === 300 && Math.round(1440 - at.x - at.width) === 16, 'at the top right, as wide as the meetings card', at)
    ok(await drawn() > 10, 'listening: its wave moves', await drawn())
    const less = await T.p.evaluate(() => { const c = document.querySelector('.talk-card'); return { controls: [...c.querySelectorAll('button')].filter((x) => !x.getAttribute('aria-label') && !x.innerText.trim()).length, hidden: c.querySelector('.tkf-shape').getAttribute('aria-hidden'), live: c.querySelector('.tk-state').getAttribute('role') } })
    ok(!less.controls && less.hidden === 'true' && less.live === 'status', 'to a screen reader: every button has a name, and the state is said as it changes', less)
    await press('Minimize'); await sleep(200)
    ok(await small() && /Listening/.test(await card.innerText()) && await mics() === 1 && await T.state() === 'listening', 'Minimize: one line that says it listens, and it goes on', [await box(), await card.innerText(), await mics()])
    await away(); await sleep(700)
    await press('Mute'); ok(!!(await T.is('muted', 2000)), 'Mute from the one line'); await away(); await sleep(700); await press('Unmute'); await T.is('listening', 2000)
    await away(); await sleep(900)
    ok(await small(), 'and it\'s one line again')
    await card.locator('.talk-title').hover(); await sleep(200); const opened = !(await small()); await away(); await sleep(900)
    ok(opened && await small(), 'open while you point at it')
    await warm()
    const a = await T.say("what's blocked?"); await T.sound(true, a.to)
    ok(await T.state() === 'speaking' && await small() && /Speaking/.test(await card.innerText()), 'it answers aloud all the same, and the line says so', await card.innerText())
    await T.hush(a.to)
    // Pinned again by its pin, and off for the ones to come.
    await card.locator('.talk-title').hover(); await sleep(200); await press('Pin it open'); await away(); await sleep(900)
    ok(!(await small()), 'pinned: it stays open')
    await press('Mute'); await T.is('muted', 2000); await sleep(1500)
    ok(await drawn() === 0, 'muted: its shape is at rest, and nothing is drawn', await drawn()); await press('Unmute'); await T.is('listening', 2000)
    await T.p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')) }); await sleep(200)
    ok(await drawn() === 0, 'nor while the window is hidden', await drawn())
    await T.p.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')) })
    await press('Pin it open'); await away(); await sleep(900)
    const loose = await small()
    // Dragged low, it opens upward; the next one is there, one line, as it was left.
    const b0 = await box()
    await T.p.mouse.move(b0.x + 60, b0.y + 18); await T.p.mouse.down(); await T.p.mouse.move(300, 870, { steps: 8 }); await T.p.mouse.up(); await away(); await sleep(900)
    const low = await box(); await card.locator('.talk-title').hover(); await sleep(250); const tall = await box()
    ok(loose && low.y > 780 && Math.abs(low.y + low.height - tall.y - tall.height) < 2 && tall.height > 200 && tall.y > 0, 'dragged low in the window: it opens upward, its line where it was', [loose, low, tall])
    const barFirst = () => T.p.evaluate(() => document.querySelector('.talk-card .fc-head').getBoundingClientRect().top < document.querySelector('.talk-card .fc-more').getBoundingClientRect().top)
    const rose = !(await barFirst())
    await press('Pin it open'); await away(); await sleep(900)
    ok(rose && await barFirst() && !(await small()), 'pinned there, its bar is at its top'); await press('Pin it open'); await away(); await sleep(900)
    await press('End'); await until(async () => !(await card.count()), 3000, 50)
    await away(); await T.tap(); await away(); await sleep(900)
    const next = await box()
    ok(Math.abs(next.x - low.x) < 2 && Math.abs(next.y + next.height - low.y - low.height) < 2 && await small(), 'the next one: there, and one line', [low, next])
    await T.p.setViewportSize({ width: 620, height: 480 }); await sleep(300); await card.locator('.talk-title').hover(); await sleep(250)
    const tight = await box()
    ok(tight.x >= 0 && tight.y >= 0 && tight.x + tight.width <= 620 && tight.y + tight.height <= 480, 'in a small window, all of it is there', tight)
    await press('End')
    await T.close()
    // Less motion asked for: each state a still form.
    const L = await open({ name: 'less motion', also: async () => {} })
    await L.p.emulateMedia({ reducedMotion: 'reduce' }); await L.tap(); await sleep(500)
    const count = await L.p.evaluate(() => new Promise((done) => { let n = 0; const o = new MutationObserver((l) => { n += l.length }); o.observe(document.querySelector('.talk-card .tkf-shape svg'), { subtree: true, attributes: true }); setTimeout(() => done(n), 800) }))
    ok(count === 0, 'less motion asked for: its shape is still', count)
    await L.p.locator('.talk-card').getByRole('button', { name: 'End', exact: true }).first().click()
    await L.close()
  })
  // Talk pressed in the menu bar: the app's own lines for it (desktop/main.js), with the main window in front, behind
  // your other windows, minimised, closed or still opening, and everything that can keep it from starting.
  await part('Talk from the menu bar', async () => {
    const src = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
    const line = (re) => re.exec(src)?.[0] || ''
    const lines = [/^const toTalk = .*$/m, /^const TALK_STATE = .*$/m, /^let talkCard = null$/m, /^const cardOver = [\s\S]*?(?=^ipc\.handle)/m, /^ipc\.handle\('bridge:talk-card'[\s\S]*?^\}\)$/m, /^const cardMoved = .*$/m, /^for \(const ev of \['browser-window-focus'.*$/m, /^async function mainReady\([\s\S]*?^\}$/m, /^const tellMain = [\s\S]*?^\}$/m].map(line)
    const talk = line(/^    talk: [\s\S]*?(?=^    shot: )/m)
    const { makeTalkCard } = (await import('../../desktop/talkcard.js')).default
    // o: how the main window is (front, small, closed, opening: ms till its page is there, unproven), and what's
    // wrong (refuse: the microphone; none: no voice; cant: the Chief of Staff; page: anything of the page's).
    const desk = async (name, o) => {
      const { wins, how, Win, screen, onscreen } = cardWindows()
      const on = {}, log = [], notes = []
      const D = { log, notes, wins, forward: 0, T: null, over: () => (wins.at(-1)?.up ? wins.at(-1).shows : null), pressed: (x) => on['bridge:talk-card']({ sender: wins.at(-1).webContents }, x) }
      const hide = (is) => D.T?.p.evaluate((x) => { for (const [k, v] of [['hidden', x], ['visibilityState', x ? 'hidden' : 'visible']]) Object.defineProperty(document, k, { configurable: true, get: () => v }); document.dispatchEvent(new Event('visibilitychange')) }, is).catch(() => {})
      const make = () => {
        const w = appWindow()
        w.has = false; w.url = 'data:opening'; w.once = w.on = () => {}
        w.isFocused = () => w.has
        w.restore = () => { w.small = false; D.forward++ }
        w.show = () => { w.shown = true; D.forward++; hide(false) }
        w.focus = () => { w.has = true; on['browser-window-focus']() }
        w.webContents = { getURL: () => w.url, executeJavaScript: (js) => D.T.p.evaluate(js) }
        return w
      }
      const openPage = async () => {
        D.T = await open({ name, ...(o.none ? { voice: { none: true } } : {}), also: async (ctx) => {
          await APP(true)(ctx)
          await ctx.exposeFunction('deskCard', (x) => on['bridge:talk-card']({ sender: D.win().webContents }, x))
          await ctx.addInitScript((behind) => { window.bridgeApp.talkCard = (x) => window.deskCard(x); if (behind) for (const [k, v] of [['hidden', true], ['visibilityState', 'hidden']]) Object.defineProperty(document, k, { configurable: true, get: () => v }) }, !o.front)
          if (o.cant) await ctx.route(/\/api\/talk\?/, (r) => r.fulfill({ json: { chief: null, sends: [], cant: o.cant } }))
          if (o.refuse) await ctx.addInitScript(() => { const k = setInterval(() => { if (window.__talk) { window.__talk.refuse = true; clearInterval(k) } }, 5) })
          await o.page?.(ctx)
        } })
        await D.T.talk.waitFor({ timeout: 15000 })
      }
      const createWindow = async ({ quiet = false } = {}) => { const w = make(); w.shown = !quiet; if (!quiet) D.forward++; set(w); await openPage(); w.url = 'http://x/' }
      const app = new Function('BrowserWindow', 'makeTalkCard', 'screen', 'onscreen', 'path', 'fs', '__dirname', 'URL_BASE', 'desktopLog', 'app', 'ipc', 'fromApp', 'pages', 'BUNDLED', 'proveServer', 'createWindow', 'float', 'forward', 'showMain', 'notifyMenu', `let win = null\n${lines.join('\n')}\nreturn { win: () => win, set: (w) => { win = w }, ${talk} }`)(
        Win, makeTalkCard, screen, onscreen, path, NO_FILES, ROOT, 'http://x', (l) => log.push(l), { on: (ev, f) => { on[ev] = f }, getPath: () => '/x' }, { handle: (ch, f) => { on[ch] = f } }, () => true,
        { of: (u) => (u.startsWith('data:') ? null : { kind: 'own' }) }, true, async () => !o.unproven, createWindow, null, () => { D.forward++ }, () => { D.forward++ }, (...x) => notes.push(x))
      const { set } = app
      D.win = app.win
      how.draws = (w) => { if (!o.undrawn) on['bridge:talk-card']({ sender: w.webContents }, { size: [324, 84], low: false }) }
      if (!o.closed) {
        const w = make(); set(w); w.has = !!o.front; w.small = !!o.small
        if (!o.opening) { await openPage(); w.url = 'http://x/'; await sleep(900) }
      }
      D.press = () => { const at = Date.now(); const done = Promise.resolve(app.talk()); if (o.opening && !D.T) setTimeout(() => openPage().then(() => { app.win().url = 'http://x/' }), o.opening); return { at, done } }
      D.mics = () => D.T.p.evaluate(() => window.__talk.micsOn())
      D.close = async () => { await D.T?.close() }
      return D
    }
    const codes = (D) => D.log.filter((l) => /^Talk from the menu bar: /.test(l))
    const clean = (l) => l.length > 0 && l.every((x) => /^Talk from the menu bar: [\w ,:'.-]+ \(window \w+, \d+ ms\)\.$/.test(x))

    // Behind your other windows: the card over them, and Bridge AI's window left where it is.
    let D = await desk('from the menu bar, behind', {})
    let x = D.press()
    const first = await until(() => D.over(), 1500, 10)
    ok(first && Date.now() - x.at < 1000, 'its card is there at once, over the app you\'re in', [first, Date.now() - x.at])
    ok(!!(await until(() => D.over()?.state === 'listening' && D.over().kind === 'conv', 5000, 25)) && await D.mics() === 1 && await D.T.state() === 'listening' && D.forward === 0, 'it listens, says so, and Bridge AI\'s window isn\'t brought forward', [D.over(), D.forward])
    await x.done
    ok(clean(codes(D)) && /: on \(window behind/.test(codes(D)[0]), 'one line in the log, in codes', D.log)
    await warm(); await sleep(400)
    const a = await D.T.say("what's blocked?")
    ok(!!(await D.T.sound(true, a.to)) && !!(await until(() => D.over()?.state === 'speaking' && /Nothing is blocked/.test(D.over().it) && /blocked/.test(D.over().you), 3000, 25)), 'its answer is read aloud, and is on the card with what you said', D.over())
    await D.T.hush(a.to)
    // Pressed again, looking for it: it goes on. Minimised, it opens again.
    D.pressed({ do: 'small' }); await until(() => D.over()?.small, 2000, 25); const small = D.over()?.small
    x = D.press(); await x.done; await sleep(500)
    ok(small && D.over()?.kind === 'conv' && !D.over().small && await D.mics() === 1 && D.log.some((l) => /: on already/.test(l)), 'pressed again: it doesn\'t end what\'s going on, and shows it whole', [small, D.over()?.state, D.log])
    D.pressed({ do: 'mute' })
    ok(!!(await until(() => D.over()?.state === 'muted' && D.over().muted, 2000, 25)), 'Mute on it', D.over()?.state)
    D.pressed({ do: 'unmute' }); await until(() => D.over()?.state === 'listening', 2000, 25)
    // A message about to go, stopped there.
    const c0 = chiefGot().length
    await D.T.say('tell the payments agent to run the refund test'); await until(() => chiefGot()[c0], 8000, 50)
    const sent = bridge('send', pay, 'Run the refund test')
    const s1 = await until(() => D.over()?.sends[0], 8000, 25)
    if (s1) D.pressed({ do: 'stop', id: s1.id })
    const how = await Promise.race([sent, sleep(9000).then(() => ({ out: 'still held, or sent' }))])
    ok(!!s1 && /said stop, so it wasn't sent/.test(how.out), 'Stop on it stops a message about to be sent', [s1, how.out])
    D.pressed({ do: 'end' })
    ok(!!(await until(() => !D.over(), 3000, 25)) && !!(await until(async () => await D.mics() === 0, 2000, 25)), 'End: over, the card gone and the microphone off', D.over())
    await D.close()

    // In front: its own card there, and no other.
    D = await desk('from the menu bar, in front', { front: true })
    await D.press().done
    ok(await D.T.is('listening', 5000) && !D.over() && /window front/.test(codes(D)[0]), 'in front: the card in it', [await D.T.state(), D.log])
    await D.close()

    // Closed, and still opening: the card says so meanwhile, and nothing opens over you.
    for (const [k, o] of [['closed', { closed: true }], ['still opening', { opening: 2500 }], ['minimised', { small: true }]]) {
      D = await desk(`from the menu bar, ${k}`, o)
      x = D.press()
      const soon = await until(() => D.over(), 1500, 10)
      const later = o.opening && await until(() => D.over()?.act === 'slow', 4000, 25)
      ok(soon && (!o.opening || later) && !!(await until(() => D.over()?.state === 'listening', 15000, 25)) && !D.forward, `${k}: the card at once, then listening, its window left as it is`, [soon, later, D.over(), D.forward])
      await x.done
      await D.close()
    }

    // What can keep it from starting: said on the card, with the microphone off, and logged.
    const NOT = [
      ['the app isn\'t ready', { unproven: true }, (v) => v.kind === 'app' && v.act === 'unready', /window not ready/],
      ['no microphone', { refuse: true }, (v) => v.error && v.main === 'app' && /microphone/i.test(v.line), /no microphone/],
      ['no Chief of Staff', { cant: "Chief of Staff runs on Claude Code, which isn't installed yet." }, (v) => v.error && v.main === 'chat' && /isn't installed yet/.test(v.line), /chief not set up/],
    ]
    for (const [k, o, is, code] of NOT) {
      D = await desk(`from the menu bar, ${k}`, o)
      x = D.press()
      ok(!!(await until(() => D.over() && is(D.over()), 6000, 25)), `${k}: the card says so`, D.over())
      await x.done
      ok(clean(codes(D)) && code.test(codes(D)[0]) && await D.mics() === 0, `${k}: logged, and nothing listens`, D.log)
      D.pressed({ do: D.over()?.main === 'app' ? 'app' : 'end' })
      await D.close()
    }
    // Not even the card can be drawn: a notification.
    D = await desk('from the menu bar, no card', { unproven: true, undrawn: true })
    await D.press().done
    ok(D.notes.length === 1 && /isn't listening/.test(D.notes[0][1]), 'its card can\'t be shown either: a notification says it', D.notes)
    await D.close()

    // Nothing to read answers with: said there too, with the voice to download, and the answer to read.
    D = await desk('from the menu bar, no voice', { none: true })
    await D.press().done
    await warm(); await sleep(400)
    await D.T.say("what's blocked?")
    ok(!!(await until(() => (D.over()?.offer?.mb > 0 || /no voice to read answers with/.test(D.over()?.notes[0]?.text)) && /Nothing is blocked/.test(D.over().it), 12000, 25)), 'no voice here: the card says so (or offers one), and shows the answer', D.over())
    await D.close()
  })
  // The card itself over other apps: the one in Bridge AI's window (TalkFace.jsx), told what to show.
  const VIEW = (o) => ({ kind: 'conv', state: 'listening', label: 'Listening', line: 'Just talk. It answers when you pause.', you: '', it: '', notes: [], sends: [], offer: null, refused: null, mute: true, muted: false, held: false, main: '', chat: true, end: true, small: false, pinned: true, ...o })
  const LONG = 'The quarterly reconciliation of every subsidiary ledger across all regions'
  await part('the card over other apps', async () => {
    for (const [name, o] of [['light', {}], ['dark', { mode: 'dark' }]]) {
      const x = await page(b, kit.url, { width: 348, height: 620, ...o, before: async (ctx) => { lets(ctx); await noServiceWorker(ctx); await ctx.addInitScript(() => { window.__did = []; window.bridgeApp = { platform: 'darwin', desktop: true, talkCard: async (d) => { window.__did.push(d) } } }) } })
      await x.p.goto(`${kit.url}/?talkcard=1`)
      const card = x.p.locator('.talk-card')
      const tell = (s) => x.p.evaluate((c) => { window.bridgeTalkNow = c; window.dispatchEvent(new Event('bridge-talk-now')) }, s)
      const did = () => x.p.evaluate(() => window.__did)
      const press = (n) => card.getByRole('button', { name: n, exact: true }).first().click()
      const high = async () => Math.round((await card.boundingBox()).height)
      const you = 'How is everything going with the agents today?'
      await until(async () => { await tell(VIEW({ state: 'speaking', label: 'Speaking', line: 'Talk any time to break in.', you, it: 'Four agents are open.' })); return card.isVisible() }, 10000, 200)
      await x.p.evaluate(() => { document.documentElement.style.setProperty('background', '#7a8a99', 'important') })
      const fades = () => x.p.evaluate(() => { const e = document.querySelector('.tk-said'), s = getComputedStyle(e); const m = s.maskImage || s.webkitMaskImage; return !m || m === 'none' ? '' : [s.getPropertyValue('--gc-up'), s.getPropertyValue('--gc-down')].map((n, i) => (parseFloat(n) > 0 ? ['above', 'below'][i] : '')).join(' ').trim() })
      const plain = await fades()
      // As its words come: the card is as tall all the while, and the newest are in view.
      const tall = [await high()]
      const more = 'Payments is working on the refund test. Billing is waiting for a review of its export. The docs site is done. '
      for (let i = 1; i < 9; i++) { await tell(VIEW({ state: 'speaking', label: 'Speaking', line: 'Talk any time to break in.', you, it: more.repeat(i) })); await sleep(30); tall.push(await high()) }
      const said = await x.p.evaluate(() => { const e = document.querySelector('.tk-said'); return { more: e.scrollHeight > e.clientHeight, low: e.scrollHeight - e.scrollTop - e.clientHeight } })
      ok(new Set(tall).size === 1 && said.more && said.low < 3, `${name}: a long answer scrolls inside, and the card keeps its height`, [tall, said])
      // Where there's more it fades, rather than cutting a line in half. (Not round the keyboard's ring.)
      const edges = [plain]
      for (const at of ['end', 'middle', 'start', 'end']) { await x.p.evaluate((a) => { const e = document.querySelector('.tk-said'); e.scrollTop = a === 'start' ? 0 : a === 'end' ? e.scrollHeight : (e.scrollHeight - e.clientHeight) / 2 }, at); await sleep(120); edges.push(await fades()) }
      ok(edges.join('|') === '|above|above below|below|above', `${name}: a long answer fades where there's more, above or below, and a short one doesn't`, edges)
      await shot(x.p, `${tag}talk-card-over-${name}`)
      // Minimize: one line, which says it's on, with Mute and End, and is told its size.
      await press('Minimize')
      await until(async () => (await did()).some((d) => d.do === 'small'), 2000, 25)
      await tell(VIEW({ small: true })); await x.p.mouse.move(340, 610); await sleep(100)
      const one = await high()
      const seen = async (n) => card.getByRole('button', { name: n, exact: true }).isVisible()
      ok(one < 50 && /Listening/.test(await card.innerText()) && await seen('Mute') && await seen('End') && await seen('Show more') && await card.locator('.tkf-shape').count() === 1 && (await did()).filter((d) => d.size).at(-1).size[1] === one + 24, `${name}: Minimize makes it one line that says it listens, with Mute and End`, [one, await card.innerText(), (await did()).at(-1)])
      await shot(x.p, `${tag}talk-card-over-slim-${name}`)
      // It opens while it's pointed at, and closes after.
      await card.locator('.talk-title').hover(); const opened = await until(async () => await high() > 200, 2000, 25)
      await x.p.mouse.move(340, 610); const shut = await until(async () => await high() === one, 2500, 25)
      ok(opened && shut, `${name}: it opens while you point at it, and closes after`, [opened, shut])
      // What waits for you shows under the line all the same.
      await tell(VIEW({ small: true, line: 'About to send. Say "stop" to cancel it.', sends: [{ id: 's1', to: LONG, brief: 'Reconcile the March ledgers and say what does not add up' }] }))
      await shot(x.p, `${tag}talk-card-over-send-${name}`)
      await press('Stop'); await x.p.mouse.move(340, 610); await sleep(700)
      await tell(VIEW({ small: true, label: 'Still talking?', line: 'Say "yes" or tap to go on, or the microphone turns off.', main: 'keep' }))
      await sleep(700); await shot(x.p, `${tag}talk-card-over-still-${name}`)
      const keep = card.getByRole('button', { name: 'Keep going', exact: true })
      const k0 = await keep.boundingBox(); await keep.hover(); const grown = await until(async () => await high() > 200, 2000, 25); const k1 = await keep.boundingBox()
      ok(grown && await keep.count() === 1 && Math.abs(k1.y - k0.y) < 2 && Math.abs(k1.x - k0.x) < 2, `${name}: what it asks stays under the pointer as the card opens`, [k0, k1])
      await press('Keep going')
      await tell(VIEW({ state: 'paused', label: 'Paused', line: 'Zoom is using a microphone, as on a call, so it isn\'t listening or reading aloud.', main: 'anyway', held: true }))
      ok(await card.locator('button', { hasText: 'Talk Anyway' }).isVisible(), `over other apps, on a call, ${name}: Talk Anyway`)
      await sleep(700); await shot(x.p, `${tag}talk-card-over-call-${name}`)
      // No voice yet: the download, a sample and the basic voice, each on one line.
      await tell(VIEW({ you, it: 'Four agents are open.', offer: { id: 'voice', mb: 145, name: 'clara', downloading: null, error: null, plain: true } }))
      const offers = await card.locator('.talk-voice-acts > *').evaluateAll((l) => l.map((e) => [e.innerText.trim(), Math.round(e.getBoundingClientRect().height)]))
      ok(offers.length === 3 && offers.every(([, h]) => h < 34), `${name}: no voice yet: Download, Hear it and the basic voice, each on one line`, offers)
      await tell(VIEW({ state: 'lost', label: 'Not listening', kind: 'one', error: true, main: 'app', line: 'Bridge AI can\'t use the microphone yet, so it isn\'t listening.' }))
      await press('Open Bridge AI')
      await tell(VIEW({})); await press('Mute'); await press('End')
      const all = await did()
      const wide = await x.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.talk-card *')].every((e) => e.getBoundingClientRect().right <= document.querySelector('.talk-card').getBoundingClientRect().right + 1))
      ok(all.some((d) => d.do === 'stop' && d.id === 's1') && ['small', 'stay', 'app', 'mute', 'end'].every((k) => all.some((d) => d.do === k)) && wide, `the card, ${name}: each button says what was pressed, and a long name stays inside it`, all.filter((d) => d.do))
      ok(real(x.errors).length === 0, `the card, ${name}: no page errors`, x.errors)
      await x.ctx.close()
    }
  })
  // Nobody there: a television, say. (Six seconds here for the five minutes.)
  await part('still talking?', async () => {
    const also = (ctx) => ctx.route('**/api/config', async (r) => { const x = await r.fetch(); const j = await x.json(); return r.fulfill({ json: { ...j, talk: { ...j.talk, stillMs: 6000 } } }) })
    const T = await open({ name: 'still talking?', quickOff: true, also })
    await T.tap()
    const asked = () => T.voice.asked?.filter((x) => /Still talking\?/.test(x)).length || 0
    const drone = async (till) => { for (let i = 0; i < 8 && !(await till()); i++) { const x = await T.say('and then she said that the train was late again'); await sleep(Math.max(0, x.to - await T.now()) + 1600) } }
    await drone(asked)
    ok(asked() === 1 && !!(await until(async () => /Say "yes" or tap/.test(await T.line()), 3000, 50)) && /Still talking\?/.test(await T.p.locator('.tk-state').innerText()), 'talk in the room, and nobody answering it: "Still talking?", aloud and on the card', [T.voice.asked, await T.line()])
    await shot(T.p, `${tag}talk-converse-still`)
    await T.hush()
    const c0 = chiefGot().length
    await T.say('the weather tomorrow is mostly dry'); await sleep(4000)
    ok(chiefGot().length === c0, 'what\'s said then, but a yes, isn\'t sent')
    await T.say('yes'); await until(async () => !/Say "yes"/.test(await T.line()), 3000, 50)
    ok(await T.state() !== 'ended' && !/Say "yes"/.test(await T.line()) && chiefGot().length === c0, '"yes": it goes on', [await T.state(), await T.line()])
    // A pause as long as that (a meeting, say): it asks before anything counts again.
    await T.hush()
    for (let i = 0; i < 3; i++) { await kit.you('/dictation/listening', { id: 'mic-aphone', on: true }); await sleep(2500) }
    const paused = await T.state()
    await kit.you('/dictation/listening', { id: 'mic-aphone', on: false })
    ok(paused === 'paused' && !!(await until(() => asked() === 2, 4000, 50)), 'after a long pause: asked again as it goes on', [paused, asked()])
    ok(!!(await T.is('ended', 32000)) && /wasn't sure you were still there/.test(await T.line()) && await T.p.evaluate(() => window.__talk.micsOn()) === 0, 'no answer: the microphone is off, and it says why', [await T.state(), await T.line()])
    await T.close()
  })
  // Said just as the connection went: it goes once it's back, with no "Still talking?" in the way.
  await part('said as the connection went', async () => {
    const road = await makeRoad(kit.url)
    const T = await open({ name: 'said as the connection went', road, also: (ctx) => ctx.route('**/api/config', async (r) => { const x = await r.fetch(); const j = await x.json(); return r.fulfill({ json: { ...j, talk: { ...j.talk, stillMs: 6000 } } }) }) })
    await T.tap(); await sleep(3000)
    const c0 = chiefGot().length
    const n = T.voice.asked.length
    road.cut()
    await T.say('tell the payments agent to add a note about the refund'); await sleep(14000)
    ok(/What you sa(y|id) is kept/.test(await T.line()), 'without the computer, past when it would ask: the card says it\'s kept', await T.line())
    road.back()
    const got = await until(() => chiefGot()[c0], 12000, 50)
    ok(/add a note about the refund/.test(got?.text || '') && !T.voice.asked.slice(n).some((x) => /Still talking/.test(x)), 'back: it goes to the Chief of Staff, and nobody\'s asked whether they\'re there', [got?.text?.slice(0, 80), T.voice.asked.slice(n), await T.line()])
    await T.close(); road.close()
  })
  // Nobody there for "Still talking?", with an answer still to come: it's there to read when they're back.
  await part('an answer after "Still talking?"', async () => {
    let done = false
    const T = await open({ name: 'an answer after "Still talking?"', quickOff: true, also: async (ctx) => {
      await ctx.route('**/api/config', async (r) => { const x = await r.fetch(); const j = await x.json(); return r.fulfill({ json: { ...j, talk: { ...j.talk, stillMs: 6000 } } }) })
      await ctx.route(/\/api\/talk\?/, async (r) => { const x = await r.fetch(); const j = await x.json(); if (j.answer) j.answer = done ? { found: true, texts: ['The header is fixed.'] } : { found: true, texts: [], doing: { kind: 'work' } }; if (j.chief) j.chief.status = done ? 'idle' : 'working'; return r.fulfill({ json: j }) })
    } })
    await T.tap(); await sleep(400)
    const c0 = chiefGot().length
    await T.say('tell the payments agent to look at the header'); await until(() => chiefGot()[c0], 9000, 50)
    ok(!!(await T.is('ended', 60000)) && /The answer is shown here once it comes/.test(await T.line()) && await T.p.evaluate(() => window.__talk.micsOn()) === 0, 'nobody says yes: the microphone is off, and the card says the answer is still to come', await T.line())
    await shot(T.p, `${tag}talk-converse-still-working`)
    await sleep(33000)
    done = true
    ok(!!(await until(async () => /The header is fixed/.test(await T.it()), 8000, 50)) && !!(await until(async () => !/once it comes/.test(await T.line()), 5000, 50)), 'half a minute on, it comes: in the card', [await T.it(), await T.line()])
    // A send nobody was there to hear waits for a press.
    let how = null
    const sent = bridge('send', pay, 'Run the refund test').then((r) => { how = r })
    await sleep(6000)
    const s = ((await kit.api('/fleet')).talkSends || [])[0]
    ok(!how && s?.waits === true, 'and a send then waits for a press', [how, s])
    if (s) await person(`/talk/sends/${s.id}`, { do: 'stop' })
    await sent
    await T.close()
  })
  // "Thanks" after hearing what's about to go: that's no "stop". Before it's been heard to its end, it waits.
  await part('"thanks", with a send', async () => {
    const T = await open({ name: '"thanks", with a send', quickOff: true })
    const go = async (brief) => {
      await T.tap(); await sleep(500)
      const c0 = chiefGot().length
      const k = T.voice.asked.length
      await T.say('tell the payments agent to run the refund test'); await until(() => chiefGot()[c0], 9000, 50)
      await until(() => T.voice.asked.slice(k).includes('Noted.'), 9000, 50); await T.hush()
      const x = { how: null }
      x.sent = bridge('send', pay, brief).then((r) => { x.how = r })
      await until(async () => /^Sending to/.test(await T.p.evaluate(() => window.__talk.reading())), 9000, 20)
      return x
    }
    const a = await go('Run the refund test on staging')
    await T.hush(await T.now() - 100, 9000)
    await T.say('thanks')
    ok(!!(await until(async () => await T.p.evaluate(() => window.__talk.micsOn()) === 0, 6000, 50)), 'it ends')
    await until(() => a.how, 9000, 50)
    ok(/^Queued/.test(a.how?.out || ''), 'heard, then "thanks": it goes', a.how || (await kit.api('/fleet')).talkSends)
    const z = await go('Run the refund test on staging, then write down in the notes what failed and what passed, one line for each of them')
    await sleep(300)
    await T.say('thanks')
    await until(async () => await T.p.evaluate(() => window.__talk.micsOn()) === 0, 8000, 50); await sleep(5000)
    const s = ((await kit.api('/fleet')).talkSends || [])[0]
    ok(!z.how && s?.waits === true, '"thanks" said over it, before its end: it waits for a press', [z.how, s])
    if (s) await person(`/talk/sends/${s.id}`, { do: 'stop' })
    await z.sent
    await T.close()
  })
  // On a call nobody's recording: the others' voices aren't yours.
  if (process.platform !== 'win32') await part('a call meanwhile', async () => {
    const T = await open({ name: 'a call meanwhile', quickOff: true })
    const mics = () => T.p.evaluate(() => window.__talk.micsOn())
    await T.tap(); await sleep(400)
    onCall('com.google.Chrome.helper'); await sleep(2500)
    ok(await T.state() === 'listening' && (await kit.api('/fleet')).onCall?.[0]?.app === 'Chrome', 'in a browser, a browser\'s microphone may be Talk\'s own: it goes on', [await T.state(), (await kit.api('/fleet')).onCall])
    onCall('us.zoom.xos')
    ok(!!(await T.is('paused', 6000)) && /Zoom is using a microphone/.test(await T.line()) && await mics() === 0, 'a call starts: it isn\'t listening, and the card says why', [await T.state(), await T.line(), await mics()])
    await shot(T.p, `${tag}talk-converse-call`)
    const c0 = chiefGot().length
    const n = T.voice.asked.length
    await T.say('honestly I think we should let the whole Lisbon team go in March')
    let how = null
    const sent = bridge('send', pay, 'Run the refund test').then((r) => { how = r })
    await sleep(6000)
    const s = ((await kit.api('/fleet')).talkSends || [])[0]
    ok(chiefGot().length === c0 && T.voice.asked.length === n && !how && s?.waits === true, 'nothing said on it goes anywhere, nothing is read into it, and a send waits for a press', [chiefGot().slice(c0), T.voice.asked.slice(n), how, s])
    if (s) await person(`/talk/sends/${s.id}`, { do: 'stop' })
    await sent
    onCall()
    ok(!!(await T.is('listening', 6000)), 'the call over: it listens again', await T.state())
    // Talk Anyway: that app may have its microphone (a tab left open all day), till the conversation ends.
    const anyway = T.p.locator('.talk-card button', { hasText: 'Talk Anyway' })
    onCall('us.zoom.xos'); await T.is('paused', 6000)
    await anyway.click()
    ok(!!(await T.is('listening', 4000)) && await mics() === 1 && !(await anyway.count()), 'Talk Anyway: it listens, the call still on', [await T.state(), await T.line(), await mics()])
    const held = async () => ((await kit.api('/fleet')).talkSends || [])[0]
    const c1 = chiefGot().length
    const n1 = T.voice.asked.length
    await T.say('tell the payments agent to add a note')
    ok(!!(await until(() => chiefGot()[c1] && T.voice.asked.slice(n1).includes('Noted.'), 12000, 50)), 'and speaks as ever', [chiefGot().slice(c1).map((x) => x.text.slice(0, 60)), T.voice.asked.slice(n1)])
    await T.hush()
    // Somebody on the call may have asked for it: said, heard to its end, and it still waits for a press.
    let gone = null
    const asked = bridge('send', pay, 'Run the refund test').then((r) => { gone = r })
    ok(!!(await until(() => T.voice.asked.some((x) => /^Press Send now to send this to payments/.test(x)), 8000, 50)), 'a send then: it says it waits', T.voice.asked.slice(-2))
    await T.hush(); await sleep(8000)
    const w = await held()
    ok(!gone && w?.waits === true && /Others on the call may be heard too, so press Send now/.test(await T.p.locator('.talk-sends').innerText()), 'heard to its end, it isn\'t sent by itself, and the card says why', [gone, w])
    await shot(T.p, `${tag}talk-converse-call-send`)
    if (w) await person(`/talk/sends/${w.id}`, { do: 'now' })
    await asked
    ok(/^Queued|^Sent/.test(gone?.out || ''), 'Send now sends it', gone)
    // Another app's call, with Zoom allowed: that's asked too. And Zoom isn't asked again.
    onCall('us.zoom.xos', 'com.microsoft.teams2')
    ok(!!(await T.is('paused', 6000)) && /Teams is using a microphone/.test(await T.line()) && await mics() === 0, 'a second app opens its microphone: it pauses for that one', [await T.state(), await T.line(), await mics()])
    onCall('us.zoom.xos')
    ok(!!(await T.is('listening', 6000)), 'that one over: it goes on, Zoom still allowed', [await T.state(), await T.line()])
    await T.p.locator('.talk-card .talk-end').click(); await sleep(500)
    await T.talk.click()
    ok(!!(await T.is('paused', 8000)) && /Zoom is using a microphone/.test(await T.line()) && await anyway.isVisible() && await mics() === 0, 'the next conversation: it says so first, and asks again', [await T.state(), await T.line(), await mics()])
    onCall(); await T.is('listening', 6000)
    await T.close()
    // Ended by itself, with an answer still to come: the next one asks again too.
    const E = await open({ name: 'a call, and an answer still to come', quickOff: true, also: async (ctx) => {
      await ctx.route('**/api/config', async (r) => { const x = await r.fetch(); const j = await x.json(); return r.fulfill({ json: { ...j, talk: { ...j.talk, quietMs: 3000 } } }) })
      await ctx.route(/\/api\/talk\?/, async (r) => { const x = await r.fetch(); const j = await x.json(); if (j.answer) j.answer = { found: true, texts: [], doing: { kind: 'work' } }; if (j.chief) j.chief.status = 'working'; return r.fulfill({ json: j }) })
    } })
    onCall('us.zoom.xos')
    await until(async () => (await kit.api('/fleet')).onCall?.length === 1, 4000, 50)
    await E.talk.waitFor(); await sleep(300); await E.talk.click(); await E.is('paused', 8000)
    await E.p.locator('.talk-card button', { hasText: 'Talk Anyway' }).click(); await E.is('listening', 4000)
    await E.say('tell the payments agent to look at the header')
    ok(!!(await until(async () => /Still working on it\. The microphone is off/.test(await E.p.locator('.talk-card').innerText({ timeout: 500 }).catch(() => '')), 45000, 100)), '(it ends by itself, an answer still to come)', [await E.state(), await E.p.locator('.talk-card').innerText({ timeout: 500 }).catch(() => '')])
    await E.talk.click()
    ok(!!(await E.is('paused', 8000)) && /Zoom is using a microphone/.test(await E.line()) && await E.p.evaluate(() => window.__talk.micsOn()) === 0, 'Talk again: it says so first, its microphone off', [await E.state(), await E.line()])
    onCall(); await E.close()
    // The app's own window: a call in a browser counts.
    const A = await open({ name: 'a call in a browser, from the app', quickOff: true, also: APP(true) })
    await A.tap(); await sleep(400)
    onCall('com.google.Chrome.helper')
    ok(!!(await A.is('paused', 6000)) && /Chrome is using a microphone/.test(await A.line()), 'in the app, a call in a browser counts too', [await A.state(), await A.line()])
    // (Over another app, its small card says the same, with the same button.)
    const small = await A.p.evaluate(() => window.__cards.at(-1))
    await A.p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-talk-key', { detail: { type: 'stay' } })))
    ok(small?.main === 'anyway' && /Chrome is using a microphone/.test(small.line) && !!(await A.is('listening', 4000)), 'and Talk Anyway on the card over other apps goes on', [small, await A.state()])
    onCall(); await A.is('listening', 6000)
    await A.close()
  })
  // A no comes first, whatever it has asked meanwhile.
  await part('"stop" while it asks if you\'re there', async () => {
    const T = await open({ name: '"stop" while it asks if you\'re there', quickOff: true, also: (ctx) => ctx.route('**/api/config', async (r) => { const x = await r.fetch(); const j = await x.json(); return r.fulfill({ json: { ...j, talk: { ...j.talk, stillMs: 9000 } } }) }) })
    await T.tap(); await sleep(500)
    const asked = () => T.voice.asked.filter((x) => /Still talking/.test(x)).length
    const said = () => T.voice.asked.filter((x) => /^Sending to payments/.test(x)).length
    const held = async () => (await kit.api('/fleet')).talkSends || []
    const c0 = chiefGot().length
    await T.say('tell the payments agent to run the refund test'); await until(() => chiefGot()[c0], 9000, 50)
    await until(() => asked() === 1, 25000, 25)
    let how = null
    bridge('send', pay, 'Run the refund test on staging').then((r) => { how = r })
    await until(async () => (await held()).length, 6000, 50); await sleep(1500)
    ok(asked() === 1 && said() === 0 && how === null, 'a send as it asks whether anybody\'s there: it isn\'t said, nor goes, till somebody is', [asked(), said(), how])
    await T.hush()
    await T.say('stop')
    ok(!!(await until(() => how, 6000, 50)) && /wasn't sent/.test(how.out) && !!(await until(() => T.voice.asked.includes('Stopped.'), 4000, 50)), '"stop" then: not sent, and it says so', [how, T.voice.asked.slice(-3), await held()])
    // One said, and its seconds under way as the time to ask comes: it doesn't, then.
    await T.say('yes'); await until(async () => !/Say "yes"/.test(await T.line()), 4000, 25)
    const t0 = Date.now()
    const till = (ms) => sleep(Math.max(0, t0 + ms - Date.now()))
    await T.hush()
    const n = asked()
    how = null
    const c1 = chiefGot().length
    await T.say('tell the payments agent to add a note'); await until(() => chiefGot()[c1], 9000, 50)
    await till(5000)
    const k = said()
    bridge('send', pay, 'Add a note on staging').then((r) => { how = r })
    await until(() => said() > k, 9000, 25)
    await until(async () => /^Sending to/.test(await T.p.evaluate(() => window.__talk.reading())), 4000, 20)
    await until(async () => !/^Sending to/.test(await T.p.evaluate(() => window.__talk.reading())), 9000, 20)
    await till(9800)
    const during = asked()
    await T.say('no, stop')
    ok(!!(await until(() => how, 6000, 50)) && /wasn't sent/.test(how.out) && during === n, 'as one is about to go it doesn\'t ask, and a no stops it', [how, during, n])
    await T.close()
  })
  await part('an answer that fails', async () => {
    const o = { posts: [], turns: [], fail: false }
    const T = await open({ name: 'an answer that fails', quickOff: true, also: (ctx) => ctx.route(/\/api\/talk(\?.*)?$/, (r) => {
      const rq = r.request()
      if (rq.method() === 'POST') { if (o.fail) return r.fulfill({ status: 500, json: { error: 'It went wrong' } }); o.posts.push(rq.postDataJSON().text); return r.fulfill({ json: { ok: true, paneId: chief, turn: `t${o.posts.length}`, at: 1000 } }) }
      const id = /[?&]turn=(\w+)/.exec(rq.url())?.[1]
      if (id) o.turns.push(id)
      return r.fulfill({ json: { chief: { paneId: chief, status: 'idle', queued: 0 }, sends: [], ...(id ? { answer: id === 't1' ? { found: true, texts: [], doing: null } : { found: true, texts: ['Billing is exporting now.'], doing: null } } : {}) } })
    }) })
    await T.tap(); await sleep(400)
    await T.say('tell the travel agent to look at flights'); await until(() => o.posts.length === 1, 6000, 50); await sleep(2500)
    await T.say('tell billing to run the export'); await until(() => o.posts.length === 2, 8000, 50)
    ok(!!(await until(() => T.voice.asked.some((x) => /Billing is exporting now/.test(x)), 40000, 200)) && T.voice.asked.some((x) => /stopped before it answered/.test(x)), 'the first is never answered: said, and the second\'s answer is read', T.voice.asked)
    ok(/Billing is exporting now/.test(await T.it()), 'and shown', await T.p.locator('.talk-card').innerText())
    await T.hush()
    o.fail = true
    await T.say('tell the payments agent to run the refund test')
    ok(!!(await until(() => T.voice.asked.some((x) => /It went wrong/.test(x)), 6000, 50)), 'one the computer turns down: said aloud too', T.voice.asked.slice(-2))
    await T.close()
  })
  await part('an answer about a limit', async () => {
    quick({ answers: [['why did', 'Payments has stopped. It is out of credits, so nothing runs there.'], ['blocked', 'Nothing is blocked right now.']] })
    const T = await open({ name: 'an answer about a limit' })
    await T.tap(); await warm(); await sleep(400)
    const c0 = chiefGot().length
    const a = await T.say('why did payments stop?')
    await T.hush(await T.sound(true, a.to))
    ok(T.voice.asked.some((x) => /out of credits/.test(x)) && chiefGot().length === c0, 'an agent out of credits, in an answer: read to the end, and not sent on', T.voice.asked)
    const n0 = asks().length
    await T.say("what's blocked?")
    ok(!!(await until(() => asks().length > n0, 5000, 50)), 'and the next question is answered quickly too')
    quick(); await T.close()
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
      const icon = on(layers, getComputedStyle(el.querySelector('svg')).color)
      if (!el.matches('button')) return { icon, dot: icon } // (the card's shape)
      const dot = Object.assign(document.createElement('span'), { className: 'talk-lost' })
      el.append(dot)
      const out = { icon, dot: on(layers, getComputedStyle(dot).backgroundColor) }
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
    await looks(T, T.p.locator('.talk-card .tkf-shape'), 'the card\'s shape')
    await T.close()
    const P = await open({ name: 'every theme, on a phone', phone: true })
    await P.talk.waitFor({ timeout: 15000 })
    await looks(P, P.talk, 'on a phone')
    await P.close()
  })

  // The phone's own screen: one tap on any tab, then hands free.
  await part('the phone, a screen of its own', async () => {
    const T = await open({ name: 'on a phone, its own screen', phone: true })
    const p = T.p
    const pt = p.locator('.pt')
    const st = () => p.locator('.pt, .pt-bar').first().getAttribute('data-state', { timeout: 500 }).catch(() => null)
    const is = (s, ms = 9000) => until(async () => await st() === s, ms, 25)
    const btn = p.locator('.topbar .pt-btn')
    const seen = []
    await btn.waitFor({ timeout: 15000 })
    for (const name of ['Today', 'Chief', 'Agents', 'Meetings']) {
      const tab = p.locator('.tabbar [role="tab"]', { hasText: name }).first()
      if (!await tab.count()) continue
      await tab.click(); await sleep(250)
      seen.push(await btn.isVisible())
    }
    ok(seen.length >= 3 && seen.every(Boolean), 'Talk is in the top bar on every tab', seen)
    const at = await T.now()
    await btn.click()
    ok(await is('listening'), 'one tap: a screen of its own, listening')
    const took = Math.round(await T.now() - at)
    ok(took < 1500, `listening ${took} ms after the tap`)
    ok(!!(await until(() => pt.evaluate((e) => { const r = e.getBoundingClientRect(); return r.top <= 0 && r.left <= 0 && r.right >= innerWidth && r.bottom >= innerHeight }), 2000, 50)), 'over the whole screen')
    ok(await pt.locator('button').count() === 5, 'nothing to decide: the words, Mute, End and the way back only', await pt.locator('button').evaluateAll((x) => x.map((b) => b.getAttribute('aria-label') || b.innerText)))
    await warm(); await sleep(400)
    const a = await T.say('how is everything going?')
    ok(await is('speaking'), 'it answers with nothing pressed')
    ok(/Four agents are open/.test(await p.locator('.pt-it').innerText()) && /how is everything going/i.test(await p.locator('.pt-you').innerText()), 'your words and its answer on the screen')
    // Over it, by talking.
    await sleep(700)
    const c = await T.say('stop')
    ok(!!(await T.sound(false, c.from, 1500)), 'talked over: quiet')
    await is('listening')
    // The words folded away, and back.
    await pt.locator('button[aria-label="Show the words"]').click()
    ok(await p.locator('.pt-said').count() === 0, 'the words fold away')
    await pt.locator('button[aria-label="Show the words"]').click()
    // Pulled down: a bar over the tab, the same conversation.
    await p.mouse.move(195, 300); await p.mouse.down(); for (let y = 300; y <= 460; y += 20) await p.mouse.move(195, y); await p.mouse.up()
    ok(!!(await until(() => p.locator('.pt-bar').isVisible(), 3000, 50)) && await pt.count() === 0, 'pulled down: a small bar')
    await p.locator('.tabbar [role="tab"]', { hasText: 'Agents' }).first().click()
    const b2 = await T.say('what is blocked?')
    ok(!!(await T.sound(true, b2.to, 6000)) && await is('speaking', 3000), 'on another tab: still listening, and it answers')
    await p.locator('.pt-bar-open').click()
    ok(await pt.isVisible(), 'the bar opens the screen again')
    await pt.locator('.pt-act', { hasText: 'End' }).click()
    ok(await p.locator('.pt, .pt-bar').count() === 0 && await until(() => p.evaluate(() => window.__talk.micsOn() === 0), 3000, 50), 'End: gone, the microphone off')
    void a
    // The address that opens it.
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-talk')))
    await sleep(1500)
    ok(await T.p.evaluate(() => window.__talk.micsOn()) === 0 && /Tap Talk to start/.test(await p.locator('.pt-line').innerText()), 'asked by an address (the phone app\'s bridgeai://talk, which any page can open): open, the microphone off till it\'s tapped', await p.locator('.pt-line').innerText())
    // (Tapped twice, with the microphone slow to open.)
    await p.evaluate(() => { const g = MediaDevices.prototype.getUserMedia; MediaDevices.prototype.getUserMedia = async function (...a) { const x = await g.apply(this, a); await new Promise((r) => { setTimeout(r, 700) }); return x }; const x = document.querySelector('.pt-act'); x.click(); setTimeout(() => x.click(), 200) })
    ok(await is('listening') && await T.p.evaluate(() => window.__talk.micsOn()) === 1, 'tapped twice: listening, once', await p.locator('.pt-line').innerText())
    await pt.locator('.pt-act', { hasText: 'End' }).click()
    await T.close()
  })
  // Its pictures: each state, light, dark and Forest, at 390 and 320, and on its side.
  await part('the phone, pictures', async () => {
    const LOOKS = [['light', 390, 844, {}], ['dark', 390, 844, { mode: 'dark' }], ['forest', 390, 844, { theme: 'forest' }], ['320-light', 320, 568, {}], ['320-dark', 320, 568, { mode: 'dark' }], ['320-forest', 320, 568, { theme: 'forest' }], ['side-light', 844, 390, {}], ['side-dark', 844, 390, { mode: 'dark' }]]
    quick({ first: 1500 })
    for (const [look, w, h, o] of LOOKS) {
      const sends = { now: [] }
      const T = await open({ name: `the phone, ${look}`, phone: true, ...o, also: async (ctx) => {
        await ctx.route(/\/api\/talk(\?.*)?$/, async (r) => { if (!sends.now.length || r.request().method() !== 'GET') return r.fallback(); const x = await r.fetch(); return r.fulfill({ response: x, json: { ...await x.json(), sends: sends.now } }) })
        await ctx.route('**/api/talk/sends/*', (r) => r.fulfill({ json: { sends: sends.now } }))
      } })
      const p = T.p
      await p.setViewportSize({ width: w, height: h })
      const pic = (n) => p.screenshot({ path: path.join(OUT, 'shots', `${tag}talk-phone-${n}-${look}.png`) })
      const st = () => p.locator('.pt, .pt-bar').first().getAttribute('data-state', { timeout: 500 }).catch(() => null)
      const is = (s, ms = 9000) => until(async () => await st() === s, ms, 25)
      const fits = async (what) => {
        const bad = await p.evaluate(() => { const box = document.querySelector('.pt, .pt-bar'); return [...box.querySelectorAll('button, .pt-state, .pt-line, .talk-send, p')].filter((e) => { const r = e.getBoundingClientRect(); const in2 = e.closest('.pt-said'); return r.width && (r.left < -1 || r.right > innerWidth + 1 || (!in2 && (r.top < -1 || r.bottom > innerHeight + 1))) }).map((e) => e.className || e.tagName) })
        ok(!bad.length, `${look}: ${what}: all of it on the screen`, bad)
        // (The shape, its words, what's said, what's to be sent, the buttons: none over another.)
        const on = await p.evaluate(() => { const l = [...document.querySelectorAll('.pt .pt-top, .pt .pt-shape, .pt .pt-state, .pt .pt-line, .pt .pt-said, .pt > .talk-sends, .pt .pt-acts')].map((e) => [e.className, e.getBoundingClientRect()]); const out = []; l.forEach(([a, x], i) => l.slice(i + 1).forEach(([b, y]) => { const w = Math.min(x.right, y.right) - Math.max(x.left, y.left); const h = Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top); if (w > 1 && h > 1) out.push([a, b, Math.round(h)]) })); return out })
        ok(!on.length, `${look}: ${what}: nothing over anything else`, on)
      }
      await p.locator('.topbar .pt-btn').click(); await is('listening'); await warm(); await sleep(500)
      // (Come in first: it slides up, and a slow computer may not have drawn that yet.)
      const come = () => p.evaluate(() => Promise.race([Promise.all(document.querySelector('.pt, .pt-bar').getAnimations().map((a) => a.finished.catch(() => {}))), new Promise((r) => { setTimeout(r, 10_000) })]))
      const snap = async (n) => { await come(); await pic(n); await come(); await fits(n) }
      await snap('1-ready')
      await T.say('how is everything going with the agents today?')
      await until(async () => (await p.locator('.pt-you').innerText({ timeout: 300 }).catch(() => '')).split(' ').length > 4, 4000, 25); await snap('2-listening')
      // (What it was in, and when, and what was asked of the voice: said should it fail.)
      const at0 = Date.now(); const n0 = T.voice.asked.length; const been = []
      const seen = async (x) => { const y = await st(); if (been.at(-1)?.[0] !== y) been.push([y, Date.now() - at0]); return y === x }
      await until(() => seen('thinking'), 6000, 25); await sleep(400); await snap('3-thinking')
      ok(await until(() => seen('speaking'), 12000, 25), `${look}: speaking`, [been, T.voice.asked.slice(n0), (await T.out()).slice(-4), (await p.locator('.pt').innerText({ timeout: 500 }).catch(() => '')).slice(0, 200)]); await sleep(1400); await snap('4-speaking')
      await p.locator('.pt-act').first().click()
      ok(!!(await until(async () => /It can't hear you/.test(await p.locator('.pt-line').innerText()), 2000, 50)), `${look}: muted while it speaks: says it can't hear you`)
      await is('muted', 25000); await sleep(400); await snap('5-muted')
      await p.locator('.pt-act').first().click(); await is('listening')
      await p.locator('button[aria-label="Keep talking in a small bar"]').click(); await p.locator('.pt-bar').waitFor({ timeout: 10000 }); await sleep(400); await snap('6-bar')
      const over = await p.evaluate(() => { const b = document.querySelector('.pt-bar').getBoundingClientRect(); const c = document.querySelector('.composer, .console textarea, textarea')?.getBoundingClientRect(); return c ? Math.round(c.bottom - b.top) : 0 })
      ok(over <= 0, `${look}: the bar covers none of the message box`, over)
      // About to send: on the bar, and on the screen.
      sends.now = [{ id: 'p1', to: 'The quarterly reconciliation', brief: 'Check the March invoices against the ledger', left: 3000 }]
      await until(() => p.locator('.pt-bar .talk-send').count(), 6000, 50); await snap('7-bar-send')
      await p.locator('.pt-bar-open').click(); await p.locator('.pt').waitFor({ timeout: 10000 }); await sleep(300); await snap('8-send')
      // (Two held at once, each with why: the list is scrolled, and Mute and End stay on the screen.)
      sends.now = ['p2', 'p3'].map((id) => ({ id, to: 'The quarterly reconciliation', brief: 'Check the March invoices against the ledger', waits: true, left: 0 }))
      await until(async () => await p.locator('.pt .talk-send-why').count() === 2, 6000, 50); await pic('9-two-held')
      const acts = await p.evaluate(() => [...document.querySelectorAll('.pt-act')].map((e) => Math.round(e.getBoundingClientRect().bottom - innerHeight)))
      ok(acts.length === 2 && acts.every((x) => x <= 1), `${look}: two messages held: Mute and End are on the screen`, acts)
      const now = await p.evaluate(() => { const b = document.querySelector('.pt .talk-send .btn.primary').getBoundingClientRect(); const l = document.querySelector('.pt > .talk-sends').getBoundingClientRect(); return Math.round(l.bottom - b.bottom) })
      ok(now >= 0, `${look}: and the first one's Send now, whole`, now)
      sends.now = []
      await T.close()
    }
    quick()
  })

  // Every state of the computer's card, looked at.
  for (const [where, o] of [['light', {}], ['dark', { mode: 'dark' }]]) await part(`pictures, ${where}`, async () => {
    quick({ first: 1500 })
    const T = await open({ name: `pictures, ${where}`, ...o })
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
    await shot(T.p, `${tag}talk-converse-page-${where}`)
    await T.p.keyboard.press('Escape')
    await card.getByRole('button', { name: 'Mute', exact: true }).click()
    await T.is('muted')
    await pic('5-muted')
    await card.getByRole('button', { name: 'Unmute', exact: true }).first().click()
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
