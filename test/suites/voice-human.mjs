// The voice that sounds like a person (Phonon, for English), in the browser named by BRIDGE_TEST_BROWSER, on the stand-in
// for it (stand-ins/phonon.mjs) and, for the voice from before it (Supertonic), the one for sherpa-onnx. How each
// answer is read, offered and picked otherwise: voice-chief.mjs.
//   Where it can run; which voice reads which language, by itself; the default in one line, and a sample of every voice.
//   Its program is the real one: the package at its pinned version, its WebAssembly loading on this Node with all that
//   tts-worker.js asks of it, and making a sound under the app's own rules as the smoke test has it do.
//   What it's given (ear.js aloud): numbers, money, times, versions, pull requests, names and marks written so that nothing
//   is dropped. Its sound as it's made (voicesound.js flowing): no quiet at its ends, as loud as the next, no click.
//   The computer's side: the first sound comes long before the sentence is made; a page open since before gets it whole;
//   let go of, it stops being made; its process dying in the middle of a sentence goes on from where it was; one that gives
//   up, damaged files, no space, a download cut short, too little memory: each says what went wrong.
//   In a conversation: its sentences come with the answer, each as it's made, over one connection; talked over, it stops,
//   no more is made, and the Chief of Staff's quick answers are told how much was heard.
//   Someone with the voice from before: answers go on being read with it; Talk's card offers the new one once, in a line,
//   with its size and a sample, and Not now is the last of it; Settings has it too; nothing downloads by itself. Once
//   it's here it reads the next answer. A voice picked by hand stays. In German it's the other one, with no question.
//   The offer in the card: in the window, over other apps and on a phone, and not on its one line. The card's shape moves
//   with the sound all through a long answer, in both, and is still when nothing plays.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { startKit, startSpeechModels, checks, until, sleep, browser, page, shot, noServiceWorker, TEST, OUT } from '../lib/harness.mjs'
import { talkSound, talkStandIn } from '../lib/talksound.mjs'

const { ok, done } = checks('voice-human')
process.env.BRIDGE_HOME = path.join(OUT, 'kits', 'voice-human-rules')
const ROOT = path.join(TEST, '..')
const vs = await import('../../server/voicespeak.js')
const speech = await import('../../server/speech.js')

// ---------- Where it can run, and which voice reads ----------
{
  const P = speech.PHONON
  const fit = (m, o = {}) => vs.fitNatural(m, { model: P, ...o })
  for (const [what, m] of [['a Mac with 8 GB', { platform: 'darwin', arch: 'arm64', os: '14.0', memGB: 8 }], ['an Intel Mac', { platform: 'darwin', arch: 'x64', os: '14.2', memGB: 8 }], ['Windows on Arm', { platform: 'win32', arch: 'arm64', memGB: 8 }], ['Linux with an old glibc, where sherpa-onnx can\'t run', { platform: 'linux', arch: 'x64', glibc: '2.31', memGB: 4 }]]) ok(fit(m).ok, `${what}: it runs`, fit(m))
  ok(/needs 4 GB of memory; this computer has 2 GB/.test(fit({ platform: 'linux', arch: 'x64', glibc: '2.36', memGB: 2 }).why), 'too little memory: not offered, and why', fit({ platform: 'linux', arch: 'x64', memGB: 2 }))
  ok(/newer Node/.test(fit({ platform: 'linux', arch: 'x64', memGB: 8 }, { simd: false }).why), 'nor on a Node without what its program is built with', fit({ platform: 'linux', arch: 'x64', memGB: 8 }, { simd: false }))

  const both = { have: () => true }
  const old = { have: (n) => n === speech.NATURAL }
  const none = { have: () => false }
  const who = (r) => r && `${r.model.id} ${r.sid}`
  const first = speech.FIRST_VOICE
  for (const [what, got, want] of [
    ['English', vs.naturalFor('en', null, both), `phonon ${first}`],
    ['English in Britain, by its code', vs.naturalFor('en-GB', '', both), `phonon ${first}`],
    ['English, with only the one from before', vs.naturalFor('en', null, old), 'supertonic-3 0'],
    ['English, with neither: the one to download', vs.naturalFor('en', null, none), `phonon ${first}`],
    ['German', vs.naturalFor('de', null, both), 'supertonic-3 0'],
    ['German, with an English voice picked', vs.naturalFor('de', 'phonon:maeve', both), 'supertonic-3 0'],
    ['English again, with it still picked', vs.naturalFor('en', 'phonon:maeve', both), 'phonon maeve'],
    ['English, with one of the voices from before picked by its number', vs.naturalFor('en', '7', both), 'supertonic-3 7'],
    ['a language none speaks', vs.naturalFor('th', null, both), null],
  ]) ok(who(got) === want, `${what}: ${want || 'no natural voice'}`, who(got))

  ok(P.voices[0].sid === first && P.voices[0].best && P.voices.filter((v) => v.best).length === 6 && P.voices.length === 29, 'the default is one name (FIRST_VOICE), first of the best six, of 29', P.voices.slice(0, 7))
  const src = fs.readFileSync(path.join(ROOT, 'server', 'speech.js'), 'utf8')
  ok((src.match(new RegExp(`'${first}'`, 'g')) || []).length <= 3 && /^export const FIRST_VOICE = '[a-z]+'$/m.test(src), 'and changed in one line')
  const missing = speech.NATURALS.flatMap((n) => n.voices).filter((v) => !fs.existsSync(path.join(ROOT, 'src', 'voice', 'samples', `${v.name.toLowerCase()}.mp3`)))
  ok(!missing.length, 'every voice has a sample to hear before its download, so any of them can be the default', missing)
  ok(P.files.length === 32 && P.files.every((f) => /^[0-9a-f]{64}$/.test(f.sha256) && f.bytes > 0) && /^[0-9a-f]{40}$/.test(P.rev) && P.files.slice(3).every((f) => /^[0-9a-f]{40}$/.test(f.rev) && /^voices\/[\w-]{16}\.safetensors$/.test(f.at)) && Math.abs(P.files.reduce((n, f) => n + f.bytes, 0) / 1e6 - P.mb) < 1, 'each file held to one version, its size and its checksum; the size said is the size it is', P.mb)
}

// ---------- Its program: the real one ----------
{
  const require = createRequire(import.meta.url)
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8')).packages['node_modules/phonon-tts']
  const here = JSON.parse(fs.readFileSync(path.join(path.dirname(require.resolve('phonon-tts/raw')), '..', 'package.json'), 'utf8'))
  ok(pkg.dependencies['phonon-tts'] === '0.9.0' && lock.version === '0.9.0' && /^sha512-/.test(lock.integrity) && here.version === '0.9.0' && !here.dependencies && !here.scripts?.install && !here.scripts?.postinstall, 'phonon-tts at 0.9.0 and no other, with nothing of its own to install or run', [pkg.dependencies['phonon-tts'], lock, here.version])
  const m = await import('phonon-tts/raw')
  let built = null
  for (const f of ['phonon_tts_bg.wasm', 'phonon_tts_simd_bg.wasm']) try { built ||= [f, new WebAssembly.Module(fs.readFileSync(require.resolve(`phonon-tts/wasm/${f}`)))] } catch { /* the other */ }
  m.initSync({ module: built[1] })
  const has = ['sample_rate', 'add_voice', 'start_generation', 'next_chunk', 'generation_step', 'stop_generation', 'free'].filter((f) => typeof m.Model.prototype[f] !== 'function')
  const said = await m.Model.load(Buffer.from('not a model'), Buffer.from('{}'), Buffer.from('{}'), 'q8', 'en', null, ['duration_delta=0'], 'cpu').then(() => null, (e) => String(e?.message || e))
  ok(!has.length && !!said, `its WebAssembly loads on this Node (${built[0]}), with all the app asks of it, and says why it can't load what isn't a model`, [has, said])
  // The smoke test of each built app has it make a sound (scripts/smokevoice.mjs), with a voice made up for it, held to
  // the app's list: here too, on this Node with Electron's stood in for.
  const { voiceRuns } = await import('../../scripts/smokevoice.mjs')
  const flags = require('../../desktop/serverflags.js')
  const lines = []
  const walk = (d) => { for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) { const r = `${d}/${e.name}`; if (e.isDirectory()) walk(r); else if (e.isFile()) lines.push(`${flags.sha256(fs.readFileSync(path.join(ROOT, r)))}\t-\t${r}`) } }
  for (const d of ['server', 'shared', 'node_modules/phonon-tts']) walk(d)
  const listText = `${lines.sort().join('\n')}\n`
  const dir = path.join(OUT, 'voice-human-tiny')
  const env = { ...process.env }
  delete env.BRIDGE_PHONON
  const runs = (list) => voiceRuns({ node: process.execPath, flags: [...flags.SERVER_NODE_FLAGS, '--import', pathToFileURL(path.join(TEST, 'stand-ins', 'electron-node.mjs')).href, '--import', flags.lockdownOf(ROOT, listText)], env, root: ROOT, listText: list, dir }).then((x) => x, (e) => `failed: ${e.message}`)
  const held = await runs(listText)
  ok(/^[\d.]+ s of sound in \d+ pieces \(\d+ ms\); refused when it isn't the one on the list$/.test(held), 'it makes a sound under the app\'s own rules, and is refused when it isn\'t the one the app came with', held)
  const gone = await runs(listText.replace(/^.*\/wasm\/phonon_tts\.js$/m, ''))
  ok(/^failed: .*phonon_tts\.js/.test(gone), 'and the smoke test fails when a part of it isn\'t in the app', gone)
}

// ---------- What it's given ----------
const { aloud, spoken } = await import('../../shared/talk/ear.js')
{
  const forms = [
    ['3.31.2 is out, after v3.30.1.', '3 point 31 point 2 is out, after version 3 point 30 point 1.'],
    ['It went from 12.5% to 0.25%.', 'It went from 12 point 5 percent to 0 point 2 5 percent.'],
    ['It costs $1, $3.40, $1,250.99 or £3.20, and $3.2M a year.', 'It costs 1 dollar, 3 dollars and 40 cents, 1,250 dollars and 99 cents or 3 pounds and 20 pence, and 3 point 2 million dollars a year.'],
    ['The call is at 14:05, not 2:30 PM.', 'The call is at 2 oh 5 PM, not 2 30 PM.'],
    ['It ends at 2:30 p.m.', 'It ends at 2 30 PM.'],
    ['It ends at 5 p.m.', 'It ends at 5 PM.'],
    ['PR #684, issue #1205 and BR-500.', 'PR 684, issue 12 oh 5 and BR 500.'],
    ['`src/voice/speak.js` line 42 and `userId` in package.json.', 'speak JS line 42 and user I D in package JSON.'],
    ['GPT-6 and Claude Opus 5.6 passed, o4-mini and GPT-4o failed.', 'GPT 6 and Claude Opus 5 point 6 passed, o4-mini and GPT 4 oh failed.'],
    ['Bridge AI runs on macOS 26.2 and iOS.', 'Bridge A I runs on mac O S 26 point 2 and iOS.'],
    ['kubectl, nginx, k8s and SQLite.', 'kube control, engine X, Kubernetes and S Q lite.'],
    ['Use VS Code vs. Vim, e.g. for 3-5 days.', 'Use VS Code versus Vim, for example, for 3 to 5 days.'],
    ['See boldbridge.ai or ask me@example.com.', 'See boldbridge dot A I or ask me at example dot com.'],
    ['Tom & Zoë: ~40 tokens/s, 1/2 of it (a_b).', 'Tom and Zoe: about 40 tokens a second, a half of it (a b).'],
    ['Dr. Lee starts at 9 a.m. in the U.S. office.', 'Doctor Lee starts at 9 AM in the U S office.'],
    ['Two agents need you: Payments and Billing.', 'Two agents need you: Payments and Billing.'],
  ]
  for (const [written, want] of forms) {
    const got = spoken(written).say.map((x) => aloud(x.text)).join(' ')
    ok(got === want && aloud(got) === got, `given: ${want}`, [got, aloud(got)])
  }
  ok(aloud('It ends at 2:30 p.m.') === 'It ends at 2 30 PM.' && aloud('It ends at 5 p.m.') === 'It ends at 5 PM.', 'a time that ends its sentence still ends it', aloud('It ends at 2:30 p.m.'))
  // (Marks its makers' own word list has no piece for, and a full stop with no space after it, which ends its sentence.)
  const odd = 'A/B #general <b> x_y a|b c\\d ^e ~f `g` {h} [i] © ™ € £ 1.2.3.4 a.b 9:41:07 w1:2 “q” — ½ 5µs Éa ß → ≥3 https://x.dev/a?b=c&d'
  ok(!/[#/_~<>|\\^{}[\]*`©™€£&“”½µß→]|\d\.\d|\w:\w/.test(aloud(odd)), 'whatever\'s in it, no mark it has no sound for, and no full stop inside a word', aloud(odd))
}

// ---------- Its sound, as it's made ----------
const { flowing, LOUD } = await import('../../server/voicesound.js')
{
  const rate = 24000
  const level = (x) => { const f = []; for (let i = 0; i + 240 <= x.length; i += 240) { let e = 0; for (let j = i; j < i + 240; j++) e += x[j] * x[j]; f.push(Math.sqrt(e / 240)) } return f }
  const made = (before, words, after, loud) => { const x = new Float32Array(Math.round((before + words + after) * rate)); for (let i = 0; i < x.length; i++) { const at = i / rate - before; if (at >= 0 && at < words && !(at > words * 0.4 && at < words * 0.4 + 0.2)) x[i] = loud * Math.sin(2 * Math.PI * 180 * at) } return x }
  const run = (x, was, size = 1920) => { const f = flowing(rate, was ? { was } : {}); const out = []; let first = null; for (let i = 0; i < x.length; i += size) { const p = f.push(x.subarray(i, i + size)); if (p.length) { first ??= (i + size) / rate; out.push(p) } } out.push(f.end()); const y = new Float32Array(out.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of out) { y.set(p, at); at += p.length } return { y, first, level: f.level() } }
  const x = made(0.15, 2, 0.7, 0.05)
  const one = run(x)
  const l = level(one.y)
  ok(one.first <= 0.24 && one.y.length / rate > 2 && one.y.length / rate < 2.2, 'the first of it is out by the first frame that has a voice in it; its quiet is off both ends', [one.first, one.y.length / rate])
  ok(l.filter((v) => v < 0.001).length >= 15, 'the pause inside it stays', l.filter((v) => v < 0.001).length)
  const sheer = run(new Float32Array(24000).fill(0.1)).y
  ok(sheer[0] === 0 && Math.abs(sheer[60]) > 0.01 && Math.abs(sheer[60]) < 0.09 && sheer.at(-1) === 0 && Math.abs(sheer[12000]) > 0.09, 'one that begins and ends at full loudness is faded at both, so neither clicks', [sheer[0], sheer[60], sheer.at(-1)])
  const next = level(run(x, one.level).y)
  const loud = next.slice(-60, -20).filter((v) => v > 0.02)
  ok(Math.abs(20 * Math.log10(loud.reduce((a, b) => a + b, 0) / loud.length / LOUD)) < 2.5 && Math.max(...next) < 0.2, 'a quiet voice brought up to how loud the others are', loud.slice(0, 3))
  const small = run(x, 0, 700).y
  ok(small.length === one.y.length && small.every((v, i) => Math.abs(v - one.y[i]) < 0.02), 'the same, however it\'s cut up as it comes', [small.length, one.y.length])
  ok(run(new Float32Array(9600)).y.length === 0, 'and nothing from only quiet')
}

// ---------- In a conversation: with the answer, each sentence as it's made (talkturn.js) ----------
{
  const { makeTurns } = await import('../../server/talkturn.js')
  const made = []
  let ended = 0
  let breaks = false
  const turns = makeTurns({
    hear: async () => ({ text: 'What is blocked?', raw: 'what is blocked' }),
    say: async function* (text, v, signal) {
      try { for (let i = 0; i < 5; i++) { await sleep(20); if (signal.aborted) return; if (breaks && i === 2) throw new Error('it stopped'); made.push(text); yield { pcm: Int16Array.from({ length: 480 }, () => i + 1), rate: 24000 } } } finally { ended++ }
    },
    quick: { drop() {}, answer: async () => ({ text: 'Nothing is blocked. Payments is at work.', done: true, pass: false }) },
  })
  const read = (b) => { const j = b.readUInt32LE(0); return { ...JSON.parse(b.toString('utf8', 8, 8 + j) || '{}'), n: b.length - 8 - j } }
  const take = (id, look = 1) => turns.take('conv', id, { look, at: 0, base: 0, from: 0, to: 4000, ask: true, voice: { engine: 'natural', stream: true } }, new Int16Array(4000), { ask: async () => 'a1' })
  const all = async (l, most = 99) => { const out = []; for await (const x of turns.rest(l, 0)) { if (x) out.push(read(x)); if (out.length >= most) break } return out.filter((x) => 'k' in x) }
  const got = await all((await take('turn-1')).look)
  ok(JSON.stringify(got.map((x) => [x.k, x.say || (x.over ? 'over' : ''), x.n])) === JSON.stringify([1, 2].flatMap((k) => [[k, k === 1 ? 'Nothing is blocked.' : 'Payments is at work.', 960], [k, '', 960], [k, '', 960], [k, '', 960], [k, '', 960], [k, 'over', 0]])) && got[0].rate === 24000, 'a sentence goes to the page with the first of its sound, then the rest of it, then the next', got)
  breaks = true
  const cut = await all((await take('turn-2')).look)
  ok(cut.length === 6 && cut[2].over && cut[2].failed === 'it stopped' && cut[3].say === 'Payments is at work.', 'one cut short says so, and the next is still made', cut)
  breaks = false
  made.length = 0
  ended = 0
  const l3 = (await take('turn-3')).look
  await until(() => made.length >= 2, 2000, 5)
  await take('turn-3', 2) // (they went on talking)
  await until(() => ended >= 1, 2000, 5)
  ok(made.length < 5 && ended === 1, 'they went on talking: no more of it is made', [made.length, ended])
  void l3
  turns.close('conv')
}

// ---------- The computer's side ----------
const models = await startSpeechModels('voice-human')
const kit = await startKit('voice-human', { env: models.env({ CLAUDE_STAND_IN: 'fresh' }) })
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
const IS = path.join(kit.bin, '..', 'phonon-is')
fs.mkdirSync(IS, { recursive: true })
const is = (name, v) => { if (v == null) fs.rmSync(path.join(IS, name), { force: true }); else fs.writeFileSync(path.join(IS, name), String(v)) }
const logLines = () => { try { return fs.readFileSync(path.join(kit.bin, '..', 'sherpa.log'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }
const said = (from = 0) => logLines().slice(from).filter((x) => x.tts && x.tts !== 'Yes.')
const voices = async () => (await kit.api('/voice/speak')).naturals
const it = async (id) => (await voices()).find((x) => x.id === id)
const get = async (id) => { await kit.api('/voice/natural', { id }); return until(async () => { const x = await it(id); return x.have || x.downloading?.error ? x : null }, 20000, 100) }
// Asked for as the page asks: its parts, each with when it came.
async function ask(text, o = {}, signal) {
  const t0 = Date.now()
  const r = await fetch(`${kit.url}/api/voice/speak`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, lang: 'en', engine: 'natural', stream: true, ...o }), signal })
  if (!r.ok) return { status: r.status, ...(await r.json()) }
  const parts = []
  let buf = Buffer.alloc(0)
  for await (const c of r.body) {
    buf = Buffer.concat([buf, c])
    for (;;) { if (buf.length < 8) break; const a = buf.readUInt32LE(0); const b = buf.readUInt32LE(4); if (buf.length < 8 + a + b) break; if (a) parts.push({ ...JSON.parse(buf.toString('utf8', 8, 8 + a)), pcm: Buffer.from(buf.subarray(8 + a, 8 + a + b)), at: Date.now() - t0 }); buf = buf.subarray(8 + a + b) }
  }
  return { status: r.status, parts, sound: Buffer.concat(parts.map((x) => x.pcm)), rate: parts[0]?.rate, end: parts.at(-1) }
}
const LONG = 'Billing asks if it can change the invoice table, and the phone build failed on one test.'
let b = null
try {
  await kit.api('/setup', { name: 'Tester' })
  const [p0, s0] = await voices()
  ok(p0.id === 'phonon' && p0.human && !p0.have && s0.id === 'supertonic-3' && !s0.have && !models.asked.length, 'English\'s natural voice first, the one from before beside it, and nothing downloaded', models.asked)
  const no = await ask('Hello there.')
  ok(no.status === 409 && /isn't downloaded/.test(no.error) && !models.asked.length, 'asked to read before it\'s here: it says so, and still downloads nothing', no)

  // A download that's cut short, then again.
  models.cut = 300_000
  models.slow = 20
  const cut = await get('phonon')
  ok(!cut.have && /cut short|stopped|connection/i.test(cut.downloading.error), 'a download cut short says so', cut.downloading)
  models.slow = 0
  models.asked.length = 0
  const here = await get('phonon')
  ok(here.have && models.asked.find((x) => x.name === 'model.q8.gguf')?.range, 'Try again goes on from where it was', models.asked[0])

  // As it's made: the first of it long before the last.
  is('slow', 60)
  await kit.api('/voice/speak', { warm: true, lang: 'en', engine: 'natural' })
  const a = await ask(LONG)
  const secs = a.sound.length / 2 / a.rate
  ok(a.rate === 24000 && a.parts.length > 5 && a.parts[0].pcm.length && a.end.end && Math.abs(secs - 1.8) < 0.2, 'its sound comes in pieces, all of it', [a.parts.length, secs])
  ok(a.parts[0].at < a.end.at * 0.45, 'the first of it long before the sentence is made', [a.parts[0].at, a.end.at])
  is('slow', null)
  const wav = Buffer.from(await (await fetch(`${kit.url}/api/voice/speak`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: LONG, lang: 'en', engine: 'natural' }) })).arrayBuffer())
  ok(wav.toString('ascii', 0, 4) === 'RIFF' && wav.readUInt32LE(24) === 24000 && wav.length - 44 === a.sound.length, 'a page open since before it asks for a sentence whole, and gets it', [wav.length, a.sound.length])
  const log1 = logLines().length
  await ask('I opened PR #1205 for macOS.')
  ok(said(log1)[0]?.tts === 'I opened PR 12 oh 5 for mac O S.' && said(log1)[0].sid === speech.FIRST_VOICE, 'it\'s given the words written out for it', said(log1))
  await ask('Slower.', { rate: 0.9 })
  ok(logLines().filter((x) => x.loadTts === 'phonon').at(-1).pace === 0.2, 'at the pace picked')

  // Let go of (Esc, or you talk over it): no more is made, and the next one isn't kept waiting.
  is('slow', 150)
  const stop = new AbortController()
  setTimeout(() => stop.abort(), 700)
  await ask(LONG, {}, stop.signal).catch(() => {})
  const next = await ask('And now this.')
  is('slow', null)
  ok(next.parts[0].at < 1800, 'stopped halfway: the rest of it (3 s more) isn\'t made, and the next begins at once', next.parts[0].at)

  // Its process ends in the middle of a sentence: once more by itself, from where it was.
  is('dies', 9)
  is('slow', 20)
  const pid1 = logLines().at(-1).pid
  const d = await ask(LONG)
  ok(d.end.end && d.sound.length === a.sound.length && logLines().at(-1).pid !== pid1 && !fs.existsSync(path.join(IS, 'dies')), 'its process dying in the middle of a sentence: a new one goes on where it was, and not a sample is missing or said twice', [d.sound?.length, a.sound.length, d.end])
  // It gives up, again and again.
  is('broken', 9)
  const br = await ask(LONG)
  ok(br.parts?.length > 1 && !br.end.end && /short of memory/.test(br.end.error) && br.sound.length > 0, 'a program that gives up every time: what there was of it, then why', br.end)
  is('broken', 0)
  is('broken', null)
  is('slow', null)

  // By the app's language.
  ok(/isn't downloaded/.test((await ask('Zwei Agenten brauchen dich.', { lang: 'de' })).error || ''), 'German, with only English\'s voice here: the one that speaks it is asked for')
  await get('supertonic-3')
  const log2 = logLines().length
  const de = await ask('Zwei Agenten brauchen dich, um 14:30.', { lang: 'de', voice: 'phonon:maeve' })
  ok(de.rate === 22050 && said(log2)[0].lang === 'de' && said(log2)[0].sid === 0 && said(log2)[0].tts === 'Zwei Agenten brauchen dich, um 14:30.', 'and once it is, German is read by it, whatever\'s picked for English, its words left as they are', said(log2))
  const log3 = logLines().length
  await ask('Two agents need you.', { voice: 'phonon:maeve' })
  ok(said(log3)[0].sid === 'maeve' && said(log3)[0].pid !== said(log2)[0].pid, 'English again: by the voice picked, in a process of its own', said(log3))
  const log4 = logLines().length
  await ask('Two agents need you.', { voice: 7 })
  ok(said(log4)[0].sid === 7 && said(log4)[0].speed === 1.2, 'one of the voices from before, picked by hand, stays', said(log4))

  // Damaged on this computer: put aside, and asked for again.
  await kit.api('/footprint/let-go', { kind: 'voice' })
  const file = path.join(kit.data, 'models', 'phonon', 'model.q8.gguf')
  const bytes = fs.readFileSync(file)
  bytes.write('XXXX', 0)
  fs.writeFileSync(file, bytes)
  const bad = await ask('Two agents need you.', { voice: 'phonon:zoey' })
  ok(bad.status === 409 && /files were damaged, so they were put aside\. Download it again/.test(bad.error) && !fs.existsSync(file) && !(await it('phonon')).have, 'its files damaged: it says so, puts them aside, and is to be downloaded again', bad)
  const log5 = logLines().length
  ok((await ask('Two agents need you.')).end?.end && said(log5)[0].sid === 0, 'and meanwhile the voice from before reads', said(log5))
  // (Tools' Read Aloud, started now: one voice for all of a document, though the other one comes meanwhile.)
  const doc = path.join(kit.home, 'Documents', 'Plan.txt')
  fs.mkdirSync(path.dirname(doc), { recursive: true })
  fs.writeFileSync(doc, 'The payments team asks whether the migration can wait until Monday. '.repeat(40))
  const slow = path.join(kit.data, 'models', 'supertonic-3', 'slow')
  fs.writeFileSync(slow, '')
  const readAloud = async (wait) => { const r = await fetch(`${kit.url}/api/tools/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tool: 'text-speak', inputs: [{ root: 'home', path: 'Documents/Plan.txt' }], opts: { voice: 'natural' }, wait }) }); return r.json() }
  const job = await readAloud(0)
  await until(() => said(log5).length >= 2, 10000, 50)
  models.asked.length = 0
  await get('phonon')
  const whole = async (j) => { for (let i = 0; j.state === 'running' && i < 60; i++) j = await kit.api(`/tools/jobs/${j.id}?wait=1`); return j }
  const j1 = await whole(job)
  fs.rmSync(slow, { force: true })
  const w1 = fs.readFileSync(path.join(kit.home, 'Documents', j1.outputs[0].name))
  ok(j1.state === 'done' && w1.readUInt32LE(24) === 22050 && said(log5).length >= 4 && said(log5).every((x) => x.sid === 0), 'Tools\' Read Aloud: one voice for all of a document, though the new one came meanwhile', [j1.state, said(log5).map((x) => x.sid)])
  const j2 = await whole(await readAloud(20000))
  ok(j2.state === 'done' && fs.readFileSync(path.join(kit.home, 'Documents', j2.outputs[0].name)).readUInt32LE(24) === 24000 && said(log5).at(-1).sid === speech.FIRST_VOICE, 'the next one with the new voice', j2.outputs)
  ok(models.asked.length === 1 && models.asked[0].name === 'model.q8.gguf', 'only what was damaged comes again', models.asked)
  await kit.api('/voice/natural', { id: 'phonon' }, 'DELETE')
  ok(!fs.existsSync(path.join(kit.data, 'models', 'phonon')) && !(await it('phonon')).have && (await it('supertonic-3')).have, 'Remove the download takes away that one and no other')

  // No room for it.
  const tight = await startKit('voice-human-tight', { env: models.env({ BRIDGE_MACHINE: JSON.stringify({ freeMB: 40 }) }) })
  try {
    models.asked.length = 0
    await tight.api('/voice/natural', { id: 'phonon' })
    const e = await until(async () => (await tight.api('/voice/speak')).naturals.find((x) => x.id === 'phonon').downloading?.error, 10000, 100)
    ok(/^Not enough free space: Phonon needs \d+ MB, and there's 40 MB free\.$/.test(e || '') && !models.asked.length, 'too little free space: it says how much it needs, and downloads nothing', e)
  } finally { tight.stop() }

  // ---------- The page ----------
  const B = await browser()
  b = B.b
  const tag = B.which === 'webkit' ? 'webkit-' : ''
  const real = (errors) => errors.filter((e) => !/\/api\/\S+ due to access control checks/.test(e))
  await kit.api('/settings', { talk: { follow: false } }, 'PATCH')
  await kit.api('/agents/catalog')
  await kit.api('/chief/launch', {})
  await until(async () => ((await kit.api('/fleet')).agents || []).some((x) => x.chief), 30000, 500)
  // A device with only a basic voice; what's said to it, and the sounds its mixer is given; the Chief of Staff's answer.
  let answer = 'Two agents need you. Billing asks if it can change the invoice table today.'
  let prompts = 0
  let held = [] // messages about to be sent
  const open = (o = {}) => page(b, kit.url, { ...o, before: async (ctx) => {
    await noServiceWorker(ctx)
    await o.before?.(ctx)
    await ctx.addInitScript(({ webkit }) => {
      window.__said = []
      window.__sounds = []
      const list = [{ name: 'Samantha', voiceURI: 'Samantha', lang: 'en-US', localService: true, default: true }]
      const synth = { getVoices: () => list, speak: (u) => { window.__said.push(u.text); setTimeout(() => u.onend?.(), 600) }, cancel() {}, pause() {}, resume() {}, addEventListener() {}, removeEventListener() {} }
      Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true })
      window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text } }
      const start = AudioBufferSourceNode.prototype.start
      AudioBufferSourceNode.prototype.start = function (at = 0, ...x) { window.__starting?.(this, at); if (this.buffer?.duration > 0.0002) window.__sounds.push({ start: at, dur: this.buffer.duration, rate: this.buffer.sampleRate, mixer: this.context.sampleRate, asked: this.context.currentTime }); return start.call(this, at, ...x) }
      if (webkit) Object.defineProperty(MediaDevices.prototype, 'getUserMedia', { value: async () => { const ac = new AudioContext(); const os = ac.createOscillator(); const d = ac.createMediaStreamDestination(); os.connect(d); os.start(); return d.stream }, configurable: true, writable: true })
    }, { webkit: B.which === 'webkit' })
    await ctx.route('**/api/transcribe', (r) => r.fulfill({ json: { text: "what's blocked" } }))
    await ctx.route('**/api/voice', (r) => r.fulfill({ json: { ready: true, model: true, missing: [] } }))
    await ctx.route(/\/api\/talk(\?.*)?$/, (r) => {
      if (r.request().method() === 'POST') { prompts++; return r.fulfill({ json: { ok: true, paneId: 'w9:1', turn: `t${prompts}`, at: Date.now() } }) }
      return r.fulfill({ json: { chief: { paneId: 'w9:1', status: 'idle', queued: 0 }, sends: held, ...(/[?&]turn=/.test(r.request().url()) && prompts ? { answer: { found: true, texts: [answer], doing: null } } : {}) } })
    })
  } })
  const desk = createRequire(import.meta.url)('../../desktop/talkcard.js')
  const card = (p) => p.locator('.talk-card')
  const talk = async (p, phone = false) => {
    if (phone) {
      const t = p.locator('[data-tab="mate"]')
      await t.waitFor({ timeout: 20000 })
      await t.dispatchEvent('pointerdown', { button: 0, pointerType: 'touch', isPrimary: true, pointerId: 7 })
    } else {
      if (!await p.locator('.ask-btn').count()) { await p.waitForSelector('.rail-nav-btn', { timeout: 20000 }); await p.locator('.rail-chief').click(); await p.locator('.ask-bar').waitFor({ timeout: 15000 }) }
      const r = await p.locator('.ask-btn').boundingBox()
      await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2)
      await p.mouse.down()
    }
    await until(() => p.locator('.talk-card[data-mic="listening"]').count(), 5000, 50)
    await sleep(1300)
    if (phone) await p.evaluate(() => window.dispatchEvent(new PointerEvent('pointerup', { button: 0, pointerType: 'touch', isPrimary: true, pointerId: 7 }))); else await p.mouse.up()
  }
  const read = (p) => p.evaluate(() => window.__said.filter((x) => x.trim()))
  // (Each sentence once: pieces laid one right after another are one.)
  const sounds = async (p) => { const out = []; for (const x of await p.evaluate(() => window.__sounds)) { const was = out.at(-1); if (was && Math.abs(was.start + was.dur - x.start) < 0.0005) { was.dur += x.dur; was.n++; was.last = x.asked } else out.push({ ...x, n: 1, last: x.asked }) } return out }
  const settings = async (p) => { await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'spoken-answers' } }))); const s = p.locator('.st-voice-out'); await s.locator('.voice-row').first().waitFor({ timeout: 10000 }); return s }
  const OFFER = /^There's a new voice that sounds more like a person: one 72\sMB download\.\s+Download\s+Hear it\s+Not now$/

  // How the offer sits in the card: its buttons as tall as the card's own small ones, one line each, nothing cut, the whole
  // card on the screen with no need to scroll it, and the space for what's said as tall as without it.
  const fits = (x) => x.evaluate(() => {
    const c = document.querySelector('.talk-card'), r = c.getBoundingClientRect(), more = c.querySelector('.fc-more')
    const b = [...c.querySelectorAll('.talk-better .talk-voice-acts > *')]
    const lines = (e) => { const q = document.createRange(); q.selectNode([...e.childNodes].findLast((n) => n.nodeType === 3 && n.data.trim())); return new Set([...q.getClientRects()].map((y) => Math.round(y.top))).size }
    const high = (e) => Math.round(e.getBoundingClientRect().height)
    return {
      names: b.map((e) => e.innerText.trim()), high: b.filter((e) => e.classList.contains('btn')).map(high), own: high(c.querySelector('.fc-acts .btn')), no: high(c.querySelector('.talk-better-no')), lines: b.map(lines),
      cut: [...c.querySelectorAll('.talk-better, .talk-better *')].filter((e) => e.getClientRects().length).filter((e) => { const q = e.getBoundingClientRect(); return q.right > r.right - 8 || q.left < r.left + 8 || e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline' }).map((e) => e.getAttribute('class') || e.tagName),
      scrolls: more.scrollHeight > more.clientHeight + 1, inside: r.top >= 0 && r.bottom <= innerHeight, stage: high(c.querySelector('.tkf-stage')),
    }
  })
  const sits = (x) => x.names.join() === 'Download,Hear it,Not now' && x.high.length === 2 && x.high.every((h) => h === x.own) && x.lines.every((n) => n === 1) && !x.cut.length && !x.scrolls && x.inside
  // Someone with the voice from before, none picked.
  for (const mode of ['light', 'dark']) {
    const { ctx, p, errors } = await open({ mode })
    models.asked.length = 0
    const from = logLines().length
    await talk(p)
    ok(!!(await until(async () => said(from).length >= 2 && (await sounds(p)).length >= 2, 15000, 100)) && said(from).every((x) => x.sid === 0) && !(await read(p)).length, `${mode}: the voice from before goes on reading answers`, said(from))
    const line = card(p).locator('.talk-better')
    await line.waitFor({ timeout: 5000 })
    ok(OFFER.test(await line.innerText()), `${mode}: and the card offers the new one, in a line with its size`, await line.innerText())
    ok(!models.asked.length && !(await it('phonon')).downloading, `${mode}: nothing downloads by itself`)
    await until(async () => !/Reading the answer/.test(await card(p).innerText()), 8000, 100)
    await shot(p, `${tag}talk-better-voice-${mode}`)
    const at = await fits(p)
    ok(sits(at) && at.stage === 198, `${mode}: it sits in the card as the rest does: the same small buttons, nothing cut, the space for what's said as tall as ever`, at)
    // One line: not there, nor a sign of it; open again, it is.
    await card(p).locator('.tkf-min').click()
    await p.mouse.move(700, 700)
    ok(!!(await until(() => p.locator('.talk-card.slim').count(), 3000, 50)) && !(await line.count()) && !(await card(p).locator('.tkf-more').count()) && !/new voice/.test(await card(p).innerText()), `${mode}: minimized to one line, the card doesn't show it`, await card(p).innerText())
    // (It opens as you point at it, and stays so once pinned.)
    await card(p).hover()
    await line.waitFor({ timeout: 5000 })
    await card(p).locator('.tkf-pin').click()
    await p.mouse.move(700, 700)
    ok(!!(await until(async () => await card(p).locator('.tkf-pin').getAttribute('aria-pressed').catch(() => null) === 'true', 3000, 50)) && await line.count() === 1, `${mode}: open again, it is`)
    const n = (await sounds(p)).length
    await line.locator('.talk-better-hear').click()
    const clip = await until(async () => (await sounds(p))[n], 4000, 50)
    ok(clip?.dur > 3 && clip.dur < 5 && !models.asked.length, `${mode}: Hear it: a few seconds of it, before any download`, clip)
    ok(await line.locator('.talk-better-hear').getAttribute('aria-pressed') === 'true', `${mode}: its button says it's playing`)
    await line.locator('.talk-better-hear').click()
    ok(!!(await until(async () => await line.locator('.talk-better-hear').getAttribute('aria-pressed') === 'false', 3000, 50)), `${mode}: and stops it`)
    // On the card over other apps, which is only told of it: the same, each press said to the window with the conversation.
    {
      const x = await page(b, kit.url, { mode, width: 348, height: 620, before: async (c) => { await noServiceWorker(c); await c.addInitScript(() => { window.__did = []; window.bridgeApp = { platform: 'darwin', desktop: true, talkCard: async (d) => { window.__did.push(d) } } }) } })
      await x.p.goto(`${kit.url}/?talkcard=1`)
      const said_ = { kind: 'conv', state: 'speaking', label: 'Speaking', line: 'Talk any time to break in.', you: 'What\'s blocked?', it: answer, notes: [], sends: [], offer: null, mute: true, chat: true, end: true, small: false, pinned: true }
      const tell = (o) => x.p.evaluate((v) => { window.bridgeTalkNow = v; window.dispatchEvent(new Event('bridge-talk-now')) }, desk.viewOf({ ...said_, ...o }))
      const better = { id: 'phonon', mb: 72, name: 'Zoey', downloading: null, error: null, playing: false }
      await until(async () => { await tell({ better }); return x.p.locator('.talk-better').count() }, 10000, 200)
      await x.p.evaluate((c) => { document.documentElement.style.setProperty('background', c, 'important') }, mode === 'dark' ? '#20242b' : '#cfd8e3')
      await sleep(600)
      const there = await fits(x.p)
      ok(sits(there), `${mode}: over other apps, it sits in the card the same way`, there)
      await shot(x.p, `${tag}talk-better-voice-over-${mode}`)
      for (const k of ['hear', 'no', 'get']) await x.p.locator(`.talk-better-${k}`).click()
      const told = []
      const c = desk.makeTalkCard({ main: () => null, tellPage: (d) => told.push(d.type) })
      for (const d of (await x.p.evaluate(() => window.__did)).filter((d) => d.do)) c.pressed(d)
      ok(told.join() === 'hear,later,better', `${mode}: what's pressed there gets to the window with the conversation`, told)
      await tell({ better: { ...better, downloading: 40 } })
      ok(/Downloading the new voice: 40%\./.test(await x.p.locator('.talk-better').innerText()), `${mode}: how far its download is, there too`)
      await tell({ better, small: true })
      await x.p.mouse.move(340, 612)
      ok(!!(await until(() => x.p.locator('.talk-card.slim').count(), 3000, 50)) && !(await x.p.locator('.talk-better').count()) && !(await x.p.locator('.tkf-more').count()), `${mode}: and on its one line it isn't there`)
      await x.ctx.close()
    }
    await card(p).locator('.talk-x').click()
    const s = await settings(p)
    ok(/Voices that sound more like a person 29 to choose from, made on your computer\. One download of 72 MB, from Hugging Face\./.test((await s.locator('.st-natural-ask').innerText()).replace(/\n/g, ' ')) && await s.locator('.voice-row.on .voice-name').innerText() === 'Clara', `${mode}: Settings offers it too, above the voices already here, the one that reads still picked`, await s.innerText())
    await sleep(2500) // (the light on what was opened goes)
    await s.scrollIntoViewIfNeeded()
    await shot(p, `${tag}voice-settings-better-${mode}`)
    await p.keyboard.press('Escape')
    if (mode === 'dark') {
      await talk(p)
      await line.waitFor({ timeout: 10000 })
      held = [{ id: 's1', to: 'Payments', brief: 'Run it on staging', waits: true }]
      ok(!!(await until(async () => await card(p).locator('.talk-send').count() && !(await line.count()), 8000, 50)), 'with a message waiting to be sent, the offer isn\'t there', await card(p).innerText())
      held = []
      ok(!!(await until(async () => await line.count(), 8000, 50)), 'and it\'s back once that\'s gone')
      // (Pressed on the card over other apps, it's told so here.)
      await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-talk-key', { detail: { type: 'later' } })))
      ok(!!(await until(async () => !(await line.count()), 3000, 50)), 'Not now: it goes')
      await p.reload()
      await talk(p)
      await until(async () => /Two agents need you/.test(await card(p).innerText()), 8000, 100)
      await sleep(1000)
      ok(!(await card(p).locator('.talk-better').count()), 'and isn\'t asked again')
      const again = await settings(p)
      ok(await again.locator('.st-natural-ask').count() === 1, 'Settings still has it')
    }
    ok(real(errors).length === 0, `${mode}: no page errors`, errors)
    await ctx.close()
  }
  // On a phone.
  {
    const { ctx, p, errors } = await open({ phone: true })
    await talk(p, true)
    await card(p).locator('.talk-better').waitFor({ timeout: 10000 })
    for (const width of [390, 320]) {
      await p.setViewportSize({ width, height: 760 })
      await sleep(300)
      const w = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth, Math.max(...[...document.querySelectorAll('.talk-card *')].map((x) => x.getBoundingClientRect().right))])
      const tall = await p.evaluate(() => [...document.querySelectorAll('.talk-better button')].map((x) => { const r = document.createRange(); r.selectNode([...x.childNodes].findLast((n) => n.nodeType === 3 && n.data.trim())); return new Set([...r.getClientRects()].map((y) => Math.round(y.top))).size }))
      ok(w[0] <= w[1] && w[2] <= w[1] && tall.length === 3 && tall.every((n) => n === 1), `${width} px: the offer fits the phone, each choice on one line`, [w, tall])
      const at = await fits(p)
      ok(at.high.every((h) => h === 40 && h === at.own) && at.no === 40 && !at.cut.length && at.inside && !at.scrolls, `${width} px: its buttons a thumb's size, as the card's are, and all of the card there with no scrolling`, at)
      await shot(p, `${tag}talk-better-voice-${width}`)
    }
    // The smallest phone there is.
    await p.setViewportSize({ width: 320, height: 568 })
    await sleep(300)
    const small = await p.evaluate(() => { const m = document.querySelector('.talk-card .fc-more').getBoundingClientRect(); return [...document.querySelectorAll('.talk-card .fc-acts button, .talk-better button')].map((x) => { const r = x.getBoundingClientRect(); return [x.innerText.trim(), r.top >= m.top - 1 && r.bottom <= m.bottom + 1] }) })
    ok(small.length === 6 && small.every((x) => x[1]), '320 by 568: every button of the card and of the offer is on the screen', small)
    await shot(p, `${tag}talk-better-voice-568`)
    await card(p).locator('.talk-x').click()
    const s = await settings(p)
    await sleep(2500)
    await s.scrollIntoViewIfNeeded()
    await shot(p, `${tag}voice-settings-better-phone`)
    await s.locator('.st-natural-ask .voice-more > summary').click()
    await sleep(300)
    const w = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
    ok(w[0] <= w[1], '320 px: Settings\' voices too, all of them open', w)
    ok(real(errors).length === 0, 'no page errors on the phone', errors)
    await ctx.close()
  }
  // One of them picked by hand: never asked, and it stays once the new one is here.
  {
    const { ctx, p, errors } = await open({ store: { 'cc-voice': { voice: 'natural', natural: 7 } } })
    const from = logLines().length
    await talk(p)
    await until(async () => said(from).length >= 2 && (await sounds(p)).length >= 2, 15000, 100)
    await sleep(500)
    ok(said(from).every((x) => x.sid === 7) && !(await card(p).locator('.talk-better').count()), 'a voice picked by hand reads, and nothing else is offered', said(from))
    ok(real(errors).length === 0, 'no page errors', errors)
    await ctx.close()
  }
  // Download, from the card.
  {
    const { ctx, p, errors } = await open()
    await talk(p)
    const line = card(p).locator('.talk-better')
    await line.waitFor({ timeout: 10000 })
    models.slow = 400
    await line.locator('.talk-better-get').click()
    ok(!!(await until(async () => /Downloading the new voice: \d+%\./.test(await line.innerText().catch(() => '')), 4000, 20)), 'Download: how far it\'s got')
    await shot(p, `${tag}talk-better-voice-coming`)
    const from = logLines().length
    await talk(p)
    ok(!!(await until(() => said(from).length >= 1, 10000, 50)) && said(from)[0].sid === 0, 'an answer meanwhile is read by the voice from before', said(from))
    models.slow = 0
    ok(!!(await until(async () => /The new voice is ready\. It reads what comes next\./.test(await card(p).innerText().catch(() => '')), 20000, 100)), 'ready: said', await card(p).innerText().catch(() => ''))
    await until(async () => !/Reading the answer/.test(await card(p).innerText()), 8000, 100)
    // Its sound is played as it's made: begun before the last of the sentence is.
    is('slow', 30)
    const from2 = logLines().length
    const n = (await sounds(p)).length
    await talk(p)
    let last = null
    const got = await until(async () => { const x = last = (await sounds(p)).slice(n); return x.length >= 2 && /^Billing/.test(said(from2)[1]?.tts || '') && x[1].dur > 0.99 ? x : null }, 20000, 100)
    ok(said(from2).every((x) => x.sid === speech.FIRST_VOICE) && !(await read(p)).length, 'and the next answer is read by the new one', said(from2))
    ok(got && got[0].n > 1 && got[0].start < got[0].last && got.every((x) => x.rate === x.mixer), 'heard before the sentence is all made, its pieces laid one right after another at the mixer\'s own rate', [last, said(from2)])
    is('slow', null)
    ok(got && Math.abs(got[1].start - got[0].start - got[0].dur - 0.28) < 0.0002, 'with the same pause between sentences', got)
    ok(real(errors).length === 0, 'no page errors', errors)
    await ctx.close()
  }
  {
    const { ctx, p } = await open({ store: { 'cc-voice': { voice: 'natural', natural: 7 } } })
    const from = logLines().length
    await talk(p)
    await until(() => said(from).length >= 2, 15000, 100)
    ok(said(from).every((x) => x.sid === 7), 'the voice picked by hand goes on reading for whoever picked it', said(from))
    const s = await settings(p)
    ok(await s.locator('.voice-row.on .voice-name').innerText() === 'Henry' && (await s.locator('.voice-list').first().locator('.voice-name').allInnerTexts()).join() === 'Zoey,Juniper,Maeve,Easton,Micah,Hugh,Henry', 'Settings: the best of the new ones, and the one picked', await s.locator('.voice-list').first().innerText())
    await s.scrollIntoViewIfNeeded()
    await shot(p, `${tag}voice-settings-both`)
    // One download removed, the other's voice stays picked.
    await s.locator('.voice-engine', { hasText: 'Phonon' }).locator('button').click()
    ok(!!(await until(async () => !(await it('phonon')).have, 5000, 100)) && !!(await until(async () => await s.locator('.voice-row.on .voice-name').innerText() === 'Henry', 3000, 100)), 'the new one\'s download removed: the voice picked is still picked')
    await get('phonon')
    await ctx.close()
  }
  // It gives up in the middle of a sentence, twice: this device's own voice reads on from there, and why.
  {
    answer = 'Billing asks if it can change the invoice table today, or if it should wait until the end of the month.'
    is('broken', 10)
    is('slow', 40)
    const { ctx, p, errors } = await open()
    await talk(p)
    const rest = await until(async () => (await read(p))[0], 20000, 100)
    ok(!!rest && answer.endsWith(rest) && rest.length < answer.length - 5 && (await sounds(p)).length >= 1, 'its program giving up halfway: the device\'s own voice reads on from the word it had got to', rest)
    ok(/The natural voice stopped working \(its program gave up, most often because the computer is short of memory\), so this device's own voice is reading/.test(await card(p).innerText()), 'and the card says why', await card(p).innerText())
    is('broken', null)
    is('slow', null)
    ok(real(errors).length === 0, 'no page errors', errors)
    await ctx.close()
  }
  // ---------- The card's shape, all through a long answer ----------
  // In Bridge AI's window and on the card over other apps, which is opened in the middle of a sentence, as you go to one:
  // measured from what's drawn, against the sound the mixer was given. The voice here swells and dies away every 1.6 s.
  {
    answer = 'Payments has finished the refund test and is waiting for you to say whether it can run the migration on staging before the release goes out tomorrow, and it would like to know by the end of the day, as the people who look after the database leave at five and won\'t be back until Monday morning. Billing is working through the export of last month\'s invoices, a file at a time, and has found eleven that don\'t add up, which it has put in a list for you to look at once you have a moment to spare for it. The docs site is done, the web agent has been quiet since yesterday, and nothing else needs you today.'
    is('swells', 1)
    // How big its body is, 25 times a second; how loud what's playing is, 20 ms at a time.
    const watch = () => {
      window.__sizes = []
      setInterval(() => {
        const d = document.querySelector('.talk-card .tkf-stage .tkf-shape path:nth-of-type(3)')?.getAttribute('d')
        const ends = [...(d || '').split('Z')[0].matchAll(/(-?[\d.]+) (-?[\d.]+)(?=C|$)/g)].map((m) => Math.hypot(m[1], m[2]))
        if (ends.length > 20) window.__sizes.push([Date.now(), ends.reduce((a, x) => a + x, 0) / ends.length])
      }, 40)
      window.__real = []
      window.__starting = (s, at) => {
        const x = s.buffer.getChannelData(0), n = Math.round(s.buffer.sampleRate / 50)
        if (x.length < n) return
        const loud = Array.from({ length: Math.floor(x.length / n) }, (_, i) => { let e = 0; for (let j = i * n; j < (i + 1) * n; j++) e += x[j] * x[j]; return Math.sqrt(e / n) })
        window.__real.push({ from: Date.now() + (at - s.context.currentTime + (s.context.outputLatency || 0)) * 1000, loud })
      }
    }
    let over = null // the page of the card over other apps, once there is one
    let told = null
    const show = async (v) => { told = desk.viewOf(v); if (over) await over.evaluate((s) => { window.bridgeTalkNow = s; window.dispatchEvent(new Event('bridge-talk-now')) }, told).catch(() => {}); return { seen: true } }
    const { ctx, p, errors } = await open({ before: async (c) => {
      await c.exposeFunction('__show', show)
      await c.addInitScript(watch)
      await c.addInitScript(() => {
        window.bridgeApp = { platform: 'darwin', desktop: true, talkKey: async () => ({ active: true, background: true, key: 'Control+Shift+Space' }), restKeys: async () => true, talkCard: async (v) => (/talkcard=1/.test(location.search) ? null : window.__show(v)),
          dictateStatus: async () => null, dictateConfigure: async () => null, permission: { kinds: async () => [], status: async () => 'ok', ask: async () => 'ok', open: async () => 'opened', reset: async () => null } }
        const has = Document.prototype.hasFocus
        Document.prototype.hasFocus = function () { return !window.__elsewhere && has.call(this) }
      })
    } })
    await p.waitForSelector('.topbar .talk-btn', { timeout: 20000 })
    await sleep(800)
    const start = await p.evaluate(() => new Promise((done) => window.dispatchEvent(new CustomEvent('bridge-talk-start', { detail: { at: Date.now(), away: true, done } }))))
    await sleep(1300)
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-talk-key', { detail: { type: 'talk' } })))
    const began = await until(() => p.evaluate(() => window.__real[0]?.from), 15000, 20)
    ok(began && told?.state === 'speaking', `a long answer, read by the new voice (${start})`, told)
    // You go to another app, a second and a half into its first sentence.
    await sleep(Math.max(0, began + 1500 - Date.now()))
    over = await ctx.newPage()
    await over.setViewportSize({ width: 348, height: 620 })
    await over.goto(`${kit.url}/?talkcard=1`)
    await p.evaluate(() => { window.__elsewhere = true; window.dispatchEvent(new Event('blur')) })
    await show(told)
    await over.locator('.talk-card .tkf-stage').waitFor({ timeout: 5000 })
    await over.evaluate(() => { document.documentElement.style.setProperty('background', '#cfd8e3', 'important') })
    const switched = Date.now()
    const frames = []
    for (let i = 0; i < 6; i++) { await sleep(Math.max(0, switched + 500 + i * 1880 - Date.now())); frames.push([Date.now(), await over.screenshot({ clip: { x: 0, y: 0, width: 348, height: 372 } })]) }
    await until(async () => told?.state !== 'speaking', 20000, 50)
    const real_ = await p.evaluate(() => window.__real)
    const ended = Math.max(...real_.map((x) => x.from + x.loud.length * 20))
    // (What it's drawn from rises in under a tenth of a second and falls in a quarter of one: so does this.)
    const loudAt = (t) => { for (const x of real_) { const i = Math.floor((t - x.from) / 20); if (i >= 0 && i < x.loud.length) return x.loud[i] } return 0 }
    const follows = (sizes, from, to) => {
      const a = [], b2 = []
      let l = 0
      for (let t = from; t < to; t += 20) { const v = loudAt(t); l += (v - l) * (v > l ? 0.2 : 0.09); const s = sizes.findLast(([at]) => at <= t); if (s && t - s[0] < 120) { a.push(l); b2.push(s[1]) } }
      const mean = (x) => x.reduce((q, v) => q + v, 0) / x.length
      const ma = mean(a), mb = mean(b2)
      let ab = 0, aa = 0, bb = 0
      for (let i = 0; i < a.length; i++) { ab += (a[i] - ma) * (b2[i] - mb); aa += (a[i] - ma) ** 2; bb += (b2[i] - mb) ** 2 }
      return { n: a.length, like: Math.round(ab / Math.sqrt(aa * bb || 1) * 100) / 100, by: Math.round((Math.max(...b2) - Math.min(...b2)) * 10) / 10 }
    }
    const thirds = (sizes, from) => [0, 1, 2].map((i) => follows(sizes, from + (ended - from) * i / 3, from + (ended - from) * (i + 1) / 3))
    const near = thirds(await p.evaluate(() => window.__sizes), began)
    const far = thirds(await over.evaluate(() => window.__sizes), switched + 300)
    console.log(`  shape: ${JSON.stringify({ near, far, seconds: (ended - began) / 1000, pieces: real_.length })}`)
    const moves = (x) => x.every((y) => y.n > 60 && y.like > 0.7 && y.by > 2)
    ok(ended - began > 10000 && moves(near), `the shape moves with the sound all through it (${Math.round((ended - began) / 100) / 10} s, in ${real_.length} pieces), at its start, middle and end`, near)
    ok(moves(far), 'and so does the one on the card over another app, opened in the middle of a sentence', far)
    // Nothing playing: it's still.
    await sleep(2500)
    const still = async (x) => { const l = (await x.evaluate(() => window.__sizes.slice(-20))).map((y) => y[1]); return Math.max(...l) - Math.min(...l) }
    const rest = [await still(p), await still(over)]
    await show({ ...told, state: 'speaking' })
    await sleep(2500)
    rest.push(await still(over))
    ok(rest.every((x) => x < 0.15), 'and it\'s still when nothing is playing, over another app too, even told it speaks', rest)
    // (Six moments of it side by side, for a person to look at.)
    const strip = await ctx.newPage()
    await strip.setViewportSize({ width: 348 * 6, height: 398 })
    await strip.setContent(`<body style="margin:0;display:flex;background:#cfd8e3;font:13px system-ui">${frames.map(([at, x]) => `<figure style="margin:0"><img width="348" height="372" src="data:image/png;base64,${x.toString('base64')}"><figcaption style="text-align:center">${((at - began) / 1000).toFixed(1)} s, loudness ${Math.round(loudAt(at) * 100)}</figcaption></figure>`).join('')}</body>`)
    await shot(strip, `${tag}talk-shape-strip`)
    is('swells', null)
    ok(real(errors).length === 0, 'no page errors', errors)
    await ctx.close()
  }
  // ---------- A conversation ----------
  {
    const ears = await talkStandIn()
    const k2 = await startKit('voice-human-talk', { env: models.env({ BRIDGE_TALK_STAND_IN: ears.url, BRIDGE_TALK_QUIET_MS: '12000' }) })
    const IS2 = path.join(k2.bin, '..', 'phonon-is')
    fs.mkdirSync(IS2, { recursive: true })
    const spoke = () => { try { return fs.readFileSync(path.join(k2.bin, '..', 'sherpa.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((x) => x.tts && x.tts !== 'Yes.').map((x) => x.tts) } catch { return [] } }
    const asked = () => { try { return fs.readFileSync(path.join(k2.home, 'quick.log'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((x) => x.at === 'ask') } catch { return [] } }
    try {
      k2.program('claude', `require(process.argv.includes('--include-partial-messages') ? ${JSON.stringify(path.join(TEST, 'stand-ins', 'talk-claude.cjs'))} : ${JSON.stringify(path.join(TEST, 'stand-ins', 'helper-claude.cjs'))})`)
      fs.writeFileSync(path.join(k2.home, 'quick.json'), JSON.stringify({ first: 200, per: 20, other: 'PASS', answers: [['blocked', 'Payments is waiting for you to say whether it can run the migration on staging before the release goes out tomorrow. Nothing else is blocked.'], ['wait', 'Okay.']] }))
      await k2.api('/setup', { name: 'Tester' })
      await k2.api('/agents/catalog')
      await k2.api('/chief/launch', {})
      await until(async () => ((await k2.api('/fleet')).agents || []).some((x) => x.chief), 30000, 500)
      await k2.api('/voice/natural', { id: 'phonon' })
      await until(async () => (await k2.api('/voice/speak')).naturals.find((x) => x.id === 'phonon').have, 20000, 100)
      const { ctx, p, errors } = await page(b, k2.url, { before: async (ctx) => {
        await noServiceWorker(ctx)
        await talkSound(ctx, { standIn: ears })
        await ctx.unroute('**/api/voice/speak') // (this kit's own voice)
      } })
      const state = () => p.locator('.talk-card').first().getAttribute('data-state', { timeout: 500 }).catch(() => null)
      const say = (text) => p.evaluate((a) => window.__talk.say(a), text)
      const out = () => p.evaluate(() => window.__talk.out)
      await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
      await p.locator('.topbar .talk-btn').click()
      await until(async () => await state() === 'listening', 10000, 25)
      await sleep(1500)
      fs.writeFileSync(path.join(IS2, 'slow'), '55') // (2.2 s of sound in 1.7 s)
      const kept = spoke().length // (the short things it says often, made ahead)
      const answers = () => spoke().slice(kept)
      const q1 = await say("what's blocked?")
      const s1 = await until(async () => (await out()).find((e) => e.on && e.at > q1.to)?.at, 10000, 20)
      ok(s1 && s1 - q1.to < 2500 && /^Payments is waiting/.test(answers()[0] || '') && answers().length === 1, `a conversation: the answer heard ${Math.round(s1 - q1.to)} ms after the last word, its first sentence still being made`, [answers(), (await out()).slice(-3)])
      ok(await state() === 'speaking', 'speaking')
      await sleep(900)
      const over = await say('wait')
      const hush = await until(async () => (await out()).find((e) => !e.on && e.at > over.from)?.at, 5000, 20)
      ok(hush && hush - over.from < 400, `talked over: quiet ${Math.round(hush - over.from)} ms after the first word`, (await out()).slice(-4))
      const told = await until(() => (asked().length > 1 ? asked().at(-1).text : null), 8000, 50)
      const heard = /All they heard of it was: "([^"]*)"/.exec(told || '')?.[1] || ''
      ok(/^Payments is/.test(heard) && !/before the release/.test(heard), 'and it\'s told how much of the sentence was heard', [heard, told?.slice(-400)])
      await sleep(1500)
      const since = (await out()).filter((e) => e.at > hush + 20)
      const loud = since.reduce((ms, e, i) => ms + (e.on ? (since[i + 1]?.at ?? hush + 3000) - e.at : 0), 0)
      ok(loud < 1000, `nor is the rest of it heard (${Math.round(loud)} ms of sound after that, its "Okay.")`, [since, answers()])
      fs.rmSync(path.join(IS2, 'slow'))
      ok(real(errors.filter((e) => !/WebSocket/.test(e))).length === 0, 'no page errors in a conversation', errors)
      await ctx.close()
    } finally { k2.stop(); ears.close() }
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await b?.close()
  kit.stop()
  models.stop()
}
process.exit(done().fail ? 1 : 0)
