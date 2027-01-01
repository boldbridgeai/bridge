// Bridge AI on Apple Watch (mobile/ios: Watch, WatchWidgets, Wrist, BridgeAI/WatchDesk.swift).
//   On a Mac with Swift, the app's own code, built here and run: when someone has finished talking, in a
//   quiet room and a noisy one; the Chief of Staff's answer followed as it's written, each finished
//   sentence said once and a long one cut off aloud, not on screen; what doesn't fit in one message left
//   out. And the iPhone's side of the Watch, through a real relay to a real Bridge AI with a stand-in
//   Claude Code and speech to text: what needs you and who's working; what was said, in pieces of sound,
//   as words; said to the Chief of Staff, not before its AI provider is allowed on the phone, and its
//   answer; what it's about to send, stopped, and sent three seconds after it's been heard; a question
//   answered, once, and never one that has moved on.
//   From its files, anywhere: the Watch has no pairing, no link and no network of its own; the iPhone does
//   a fixed list of things for it, at addresses the Watch never names; a permission's Yes only under all
//   of what it's for; and the four targets carry each other, with one version and team.
import fs from 'node:fs'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { checks, startKit, startRelay, startSpeechModels, until, sleep, ROOT, TEST, OUT, IS_MAC } from '../lib/harness.mjs'
import { linkAs } from '../lib/linkclient.mjs'
import { newKey } from '../../relay/web/link.js'

const { ok, done } = checks('ios-watch')
const IOS = path.join(ROOT, 'mobile', 'ios')
const read = (...p) => fs.readFileSync(path.join(...p), 'utf8')
const code = (...p) => read(...p).replace(/\/\/.*$/gm, '')
const all = (d) => fs.readdirSync(path.join(IOS, d)).filter((f) => f.endsWith('.swift')).map((f) => code(IOS, d, f)).join('\n')

// ---------- From its files ----------
const yml = read(IOS, 'project.yml')
const target = (t) => yml.split(/^ {2}(?=\w[\w-]*:\s*$)/m).find((b) => b.startsWith(`${t}:`)) || ''
const watch = all('Watch')
ok(/- target: Watch\s+embed: true/.test(target('BridgeAI')) && /- target: WatchWidgets\s+embed: true/.test(target('Watch')) && /platform: watchOS/.test(target('Watch')) && /PRODUCT_BUNDLE_IDENTIFIER: dev\.bridge-ai\.phone\.watchkitapp\n/.test(target('Watch')) && /PRODUCT_BUNDLE_IDENTIFIER: dev\.bridge-ai\.phone\.watchkitapp\.widgets\n/.test(target('WatchWidgets')), 'the iPhone app carries the Watch app, which carries its watch face button')
const plist = read(IOS, 'Watch', 'Info.plist')
ok(/WKCompanionAppBundleIdentifier<\/key>\s*<string>dev\.bridge-ai\.phone</.test(plist) && /NSMicrophoneUsageDescription/.test(plist) && plist.includes(`<string>${/URL\(string: "([\w-]+):\/\/talk"/.exec(read(IOS, 'WatchWidgets', 'TalkWidget.swift'))?.[1]}</string>`), 'it says which app it goes with and what the microphone is for, and opens from the watch face')
ok(/excludes: \[Look\.swift, WristDesk\.swift\]/.test(target('Watch')) && !/path: (Push|BridgeAI|Shared|Sharing)/.test(target('Watch')) && !/URLSession|NWConnection|Keychain|SecItem|pairing/.test(watch + code(IOS, 'Wrist', 'WristWords.swift')), 'the Watch has no pairing, no link and no network of its own')
const desk = code(IOS, 'Wrist', 'WristDesk.swift')
const asked = [...desk.matchAll(/at\("(GET|POST)", "([^"]+)"/g)].map((m) => `${m[1]} ${m[2].replace(/\\\(.*?\)+/g, '…').split('?')[0]}`)
ok([...new Set(asked)].sort().join() === ['GET /api/agent-map', 'GET /api/needs-you', 'GET /api/talk', 'POST /api/talk', 'POST /api/talk/sends/…', 'POST /api/transcribe', 'POST …/api/needs-you/answer'].sort().join() && !/ask\.(path|url|method)/.test(desk), 'the iPhone does a fixed list of things for it, at addresses the Watch never names', asked)
const page = code(IOS, 'Watch', 'WatchApp.swift')
const its = code(IOS, 'Watch', 'Desk.swift')
ok(/n\.qid != qid/.test(page) && /if !a\.no, !\(await wearer/.test(its) && /what == "now" \|\| what == "said", !\(await wearer/.test(its) && /deviceOwnerAuthenticationWithWristDetection/.test(its), 'a page stays on the question it was opened at, and a Yes or a send needs the watch to know it\'s you')
// An iPhone that goes away in the middle of it says nothing for minutes: the watch stops waiting by itself, and never says a
// send was stopped, or done, that it hasn't heard so of.
const phone = code(IOS, 'Watch', 'Phone.swift'), words = code(IOS, 'Wrist', 'WristWords.swift')
const waits = Object.fromEntries([...words.slice(words.indexOf('func patience')).matchAll(/case ([\w., ]+): return (\d+)/g)].flatMap((m) => m[1].split(',').map((k) => [k.trim().slice(1), +m[2]])))
ok(/waited >= Wrist\.patience\(ask\.what\) \|\| away >= Wrist\.gone \|\| there\.map\(\{ waited - \$0\.at >= Wrist\.wakes \}\) == true/.test(phone) && waits.hear > 60 && waits.talk > 30 && ['look', 'how', 'send', 'answer'].every((k) => waits[k] > 20 && waits[k] <= 40), 'an iPhone that goes quiet is given a little longer than it gives the computer, then it says so', waits)
ok(/for _ in 0\.\.<50 where WCSession\.default\.activationState != \.activated \{/.test(phone) && /else \{ throw Joining\(\) \}/.test(phone), 'a watch that isn\'t joined to its iPhone yet says so, rather than wait on')
ok(!/try\? await Phone\.shared\.ask/.test(its) && /catch \{\s*if pressed \{ note = "It may /.test(its) && /if let e = t\.error \{[^\n]*return \}[\s\S]{0,120}if what == "stop" \{ note = "Stopped\./.test(its), 'Stop says nothing was sent only when the computer says so')
ok(!/speechRecognizer|SFSpeech|DictationTranscriber|presentTextInput/i.test(watch), 'what you say is never turned into words by the watch or a cloud: only on your computer')

const swiftc = IS_MAC ? spawnSync('xcrun', ['--find', 'swiftc'], { encoding: 'utf8' }) : null
if (swiftc?.status !== 0) {
  console.log('  (no Swift here: the app\'s own code isn\'t run)')
  done()
}
fs.mkdirSync(OUT, { recursive: true })
const bin = path.join(OUT, `watch-check-${process.pid}`)
const built = spawnSync('xcrun', ['swiftc', '-parse-as-library', '-swift-version', '5', '-o', bin, path.join(IOS, 'Push', 'PushOpen.swift'), path.join(IOS, 'Push', 'ComputerLink.swift'), ...['WristWords', 'Look', 'WristDesk'].map((f) => path.join(IOS, 'Wrist', `${f}.swift`)), path.join(TEST, 'fixtures', 'watch-check.swift')], { encoding: 'utf8' })
ok(built.status === 0, 'its code builds on its own', built.stderr?.slice(0, 1500))
if (built.status !== 0) done()
const app = spawn(bin, { stdio: ['pipe', 'pipe', 'inherit'] })
const waiting = []
let rest = ''
app.stdout.on('data', (d) => { rest += d; const ls = rest.split('\n'); rest = ls.pop(); for (const l of ls) waiting.shift()?.(JSON.parse(l)) })
const tell = (m) => new Promise((r) => { waiting.push(r); app.stdin.write(`${JSON.stringify(m)}\n`) })

let kit = null
let relay = null
let models = null
const sound = path.join(OUT, `watch-said-${process.pid}`)
try {
  // ---------- When someone has finished talking ----------
  const say = (n, l) => Array.from({ length: n }, (_, i) => l + (i % 3) * 2)
  const quiet = await tell({ do: 'hush', levels: [...say(8, -58), ...say(20, -22), ...say(6, -57), ...say(12, -20), ...say(40, -58)] })
  ok(quiet.at >= 46 + 12 && quiet.at <= 46 + 20, 'in a quiet room: a short pause isn\'t the end, a second and a half of quiet is', quiet)
  const noisy = await tell({ do: 'hush', levels: [...say(30, -38), ...say(20, -14), ...say(40, -38)] })
  ok(noisy.spoke && noisy.at > 50 && noisy.at <= 70, 'and in a noisy one, by that room\'s own noise', noisy)
  const none = await tell({ do: 'hush', levels: say(100, -55) })
  ok(none.at === null && !none.spoke, 'nobody talking is never taken as something said', none)

  // ---------- The answer, followed ----------
  const f = await tell({ do: 'follow', looks: [
    { status: 'working', found: false }, { status: 'working', found: true, answer: 'Two agents are working.', say: ['Two agents are working.'], doing: 'Looking at your agents' },
    { status: 'working', found: true, answer: 'Two agents are working. Payments is', say: ['Two agents are working.'] }, { status: 'idle', found: true, answer: 'Two agents are working. Payments is done.', say: ['Two agents are working.', 'Payments is done.'] },
    { status: 'idle', found: true, answer: 'Two agents are working. Payments is done.', say: ['Two agents are working.', 'Payments is done.'], left: false }] })
  ok(JSON.stringify(f.said) === '[[],["Two agents are working."],[],["Payments is done."],[]]' && f.done && !f.problem, 'each finished sentence is said once, as it\'s written, and it\'s over once it has stopped working', f)
  const end = { status: 'idle', found: true, answer: 'Done.', say: ['Done.'] }
  const [soon, later] = [await tell({ do: 'follow', looks: [end, end, { ...end, after: 40 }] }), await tell({ do: 'follow', looks: [end, end, { ...end, after: 70 }] })]
  ok(soon.done && !soon.over && later.over, 'and it looks a minute longer, for what the Chief of Staff hands out just after its answer', { soon, later })
  const long = Array.from({ length: 12 }, (_, i) => `${'This is a long sentence about the release '.repeat(2)}${i}.`)
  const l = await tell({ do: 'follow', looks: [{ status: 'idle', found: true, answer: long.join(' '), say: long }, { status: 'idle', found: true, answer: long.join(' '), say: long }] })
  ok(l.said.flat().at(-1) === 'There\'s more on your watch.' && l.said.flat().join('').length < 800 && l.answer.length > 1000, 'a long one is cut off aloud, not on the screen', l.said.flat().length)
  const stuck = await tell({ do: 'follow', looks: [{ status: 'idle', found: false }, { status: 'idle', found: false, after: 25 }] })
  const asks = await tell({ do: 'follow', looks: [{ status: 'blocked', found: false, queued: true }] })
  ok(stuck.done && /in its chat/.test(stuck.problem) && asks.done && /needs an answer from you/.test(asks.problem), 'with no answer to come, it says so rather than wait on', { stuck, asks })

  // ---------- One message ----------
  const need = (i) => ({ id: `n${i}`, name: 'Release notes', kind: 'permission', text: 'Do you want to proceed?', about: 'é'.repeat(5000), answers: [] })
  const p = await tell({ do: 'pack', told: { needs: Array.from({ length: 12 }, (_, i) => need(i)) } })
  const q = await tell({ do: 'pack', told: { answer: 'é'.repeat(80_000) } })
  ok(p.bytes <= 60_000 && p.needs > 2 && p.needs < 12 && q.bytes <= 60_000 && q.answer > 5000, 'what doesn\'t fit in a message to the watch is left out, never sent and lost', { p, q })

  // ---------- The iPhone's side, for real ----------
  const lost = await tell({ do: 'ask', ask: { what: 'look' } })
  ok(lost.code === 'no-computer' && /pair it with your computer/.test(lost.error), 'an iPhone with no computer: it says to pair one', lost)
  relay = await startRelay('ios-watch')
  models = await startSpeechModels('ios-watch')
  const SAID = 'Tell payments to run the refund test.'
  kit = await startKit('ios-watch', { env: (dirs) => { fs.writeFileSync(path.join(dirs.data, 'relay.json'), JSON.stringify(relay.relayFile)); return { ...models.env({ BRIDGE_SHERPA_SAYS: SAID })(dirs), BRIDGE_COMPUTER_NAME: 'Studio' } } })
  kit.program('claude', read(TEST, 'stand-ins', 'helper-claude.cjs'))
  fs.writeFileSync(path.join(kit.home, 'claude-paste-from'), '1')
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/agents/catalog')
  await kit.api('/chief/launch', {})
  await until(async () => (await kit.api('/relay')).online, 20000)
  const fleet = async () => (await kit.api('/fleet')).agents || []
  await until(async () => (await fleet()).find((a) => a.chief), 30000, 300)
  const work = path.join(kit.home, 'payments'); fs.mkdirSync(work, { recursive: true })
  const pay = (await kit.api('/agents/launch', { kind: 'claude', cwd: work, label: 'payments', newSpace: 'Acme', prompt: '[hold pay] Fix the refund test' })).paneId
  await until(async () => (await fleet()).find((a) => a.paneId === pay && a.status === 'working'), 30000, 300)
  kit.program('claude', read(TEST, 'stand-ins', 'claude.cjs'))
  const shop = path.join(kit.home, 'shop'); fs.mkdirSync(shop, { recursive: true })
  await kit.api('/agents/launch', { kind: 'claude', cwd: shop, label: 'Release notes', newSpace: 'shop', prompt: 'ask npm run deploy' })
  await until(async () => (await kit.api('/needs-you')).items.some((x) => x.qid), 30000, 300)
  await kit.api('/voice/setup', {})

  const device = await newKey(true)
  const phone = await linkAs(relay.url, { code: (await kit.api('/relay/pair', {})).pairing.code, device, about: { name: 'Test iPhone' } })
  await phone.request('GET', '/api/version')
  await until(async () => (await kit.api('/relay')).devices?.length, 10000)
  const id = (await kit.api('/relay')).devices[0].id
  await kit.you(`/relay/devices/${id}/keep`, {}).catch(() => {})
  const { subtle } = globalThis.crypto
  const mine = { relay: relay.url, name: 'Studio', pairing: { device: { priv: await subtle.exportKey('jwk', device.privateKey), pub: await subtle.exportKey('jwk', device.publicKey) }, hostKey: phone.hostKey } }
  await tell({ do: 'desk', computers: [mine], last: relay.url })
  const ask = (a, s) => tell({ do: 'ask', ask: a, ...(s ? { sound: s } : {}) })

  const look = await ask({ what: 'look' })
  const n = look.needs?.[0]
  ok(look.computer?.name === 'Studio' && look.needs?.length === 1 && n.name === 'Release notes' && n.project === 'shop' && n.kind === 'permission' && /npm run deploy/.test(n.about) && n.answers.map((x) => `${x.title}${x.no ? ' (no)' : ''}`).join() === 'Yes,No (no)', 'what needs you, with all of what it\'s for and its answers', look.needs)
  ok(look.working?.some((x) => x.name === 'payments' && x.project === 'payments') && !look.working.some((x) => /Chief/.test(x.name) || x.name === 'Release notes'), 'and who\'s working', look.working)

  // What was said: a noise, as the watch records it.
  const hz = 16000
  const pcm = Buffer.alloc(hz * 2 * 24)
  for (let i = 0; i < pcm.length / 2; i++) pcm.writeInt16LE(Math.round((Math.random() - 0.5) * 20000), i * 2)
  const head = Buffer.alloc(44); head.write('RIFF', 0); head.writeUInt32LE(36 + pcm.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(hz, 24); head.writeUInt32LE(hz * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(pcm.length, 40)
  fs.writeFileSync(`${sound}.wav`, Buffer.concat([head, pcm]))
  spawnSync('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', '24000', `${sound}.wav`, `${sound}.m4a`])
  await until(async () => (await kit.api('/voice')).ready !== false, 20000, 300)
  const pieces = Math.ceil(fs.statSync(`${sound}.m4a`).size / 48_000)
  const heard = await ask({ what: 'hear', id: 'one' }, `${sound}.m4a`)
  const secs = fs.readFileSync(path.join(path.dirname(kit.bin), 'sherpa.log'), 'utf8').trim().split('\n').map((x) => JSON.parse(x)).findLast((x) => x.seconds)?.seconds
  ok(heard.text === SAID && pieces > 1 && Math.abs(secs - 24) < 0.5, `what was said, in pieces of sound, comes back as words, turned into them on the computer`, { heard, secs, pieces })

  // To the Chief of Staff.
  const held = await ask({ what: 'talk', text: heard.text, cid: 'c1' })
  ok(held.code === 'consent' && /on your iPhone/.test(held.error), 'before its AI provider is allowed on the phone, the watch says to do that there', held)
  await phone.request('POST', '/api/ai-consent', { provider: { id: 'anthropic', name: 'Anthropic' } })
  const t = await ask({ what: 'talk', text: heard.text, cid: 'c2' })
  const twice = await ask({ what: 'talk', text: heard.text, cid: 'c2' })
  ok(!!t.turn && twice.turn === t.turn, 'then it goes, once however often it\'s asked', { t, twice })
  const a = await until(async () => { const h = await ask({ what: 'how', turn: t.turn }); return h.answer ? h : null }, 20000, 300)
  ok(a?.found && a.answer === 'Noted.' && a.say.join() === 'Noted.' && a.left === false, 'its answer, with its sentences to read aloud', a)

  // What the Chief of Staff is about to send.
  const bridge = (...args) => new Promise((r) => { const at = Date.now(); const c = spawn(process.execPath, [path.join(ROOT, 'chief', 'bin', 'bridge'), ...args], { cwd: path.join(kit.data, 'chief'), env: { ...process.env, BRIDGE_URL: kit.url, BRIDGE_HOME: kit.data, BRIDGE_THREAD: 'main' } }); let out = ''; c.stdout.on('data', (d) => { out += d }); c.stderr.on('data', (d) => { out += d }); c.on('close', (status) => r({ out, status, ms: Date.now() - at })) })
  const about = () => until(async () => (await ask({ what: 'how' })).sends?.[0], 8000, 150)
  const queued = async () => ((await kit.api('/fleet')).queue?.[pay] || []).map((x) => x.text).join('\n')
  const c1 = bridge('send', pay, 'Run the refund test')
  const s1 = await about()
  ok(s1?.to === 'payments' && s1.brief === 'Run the refund test' && s1.waits === false, 'what it\'s about to send is on the watch first', s1)
  await ask({ what: 'send', id: s1?.id, act: 'stop' })
  const o1 = await c1
  ok(o1.status !== 0 && !/refund test/.test(await queued()), 'Stop: nothing is sent', o1.out)
  const c2 = bridge('send', pay, 'Run the billing test')
  const s2 = await about()
  await ask({ what: 'send', id: s2?.id, act: 'said' })
  const o2 = await c2
  ok(o2.status === 0 && o2.ms >= 2800 && /billing test/.test(await queued()), 'heard to its end and not stopped: it goes three seconds later', o2)
  ok((await ask({ what: 'send', id: 'x', act: 'delete' })).error && (await ask({ what: 'send', id: '../../api/x', act: 'stop' })).error, 'nothing else can be done to one, nor to an address made up', null)

  // For a computer the iPhone has let go of since: nothing said or pressed goes to another.
  const other = await ask({ what: 'talk', text: 'Deploy it', cid: 'c9', relay: 'https://gone.example.com' })
  const seen = await ask({ what: 'look', relay: 'https://gone.example.com' })
  ok(other.code === 'no-computer' && !other.turn && seen.computer?.name === 'Studio', 'words for a computer the iPhone has let go of go to no other one', { other, seen: seen.computer })

  // An answer to what needs you.
  const answers = () => { try { return fs.readFileSync(path.join(kit.home, 'claude-answers.log'), 'utf8').trim().split('\n').filter(Boolean) } catch { return [] } }
  const old = await ask({ what: 'answer', id: n?.id, qid: 'another', n: n?.answers[0].n })
  ok(old.code === 'changed' && !answers().length, 'an answer to a question that isn\'t the one shown types nothing', old)
  const no = n?.answers.find((x) => x.no)
  const r = await ask({ what: 'answer', id: n?.id, qid: n?.qid, n: no?.n })
  ok(r.text === 'No' && !!(await until(() => answers().length === 1, 8000, 100)), 'No is typed into the agent', { r, answers: answers() })
  const again = await ask({ what: 'answer', id: n?.id, qid: n?.qid, n: no?.n })
  await sleep(500)
  ok(again.code === 'changed' && answers().length === 1, 'and pressed again, nothing is', again)

  phone.close?.()
  await kit.stop(); kit = null
  const began = Date.now(), there = await ask({ what: 'there' }), took = Date.now() - began
  ok(JSON.stringify(there) === '{}' && took < 1000, 'asked whether it\'s there, the iPhone says so at once, with nothing else, though the computer is off', { there, took })
  const off = await ask({ what: 'look' })
  ok(off.code === 'offline' && /^Studio is offline/.test(off.error), 'with the computer off, it says which and why', off)
} finally {
  app.stdin.end(); app.kill()
  fs.rmSync(bin, { force: true }); fs.rmSync(`${sound}.wav`, { force: true }); fs.rmSync(`${sound}.m4a`, { force: true })
  await kit?.stop(); models?.stop(); await relay?.stop()
}
done()
