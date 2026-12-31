// The voice Chief of Staff, in the browser named by BRIDGE_TEST_BROWSER: talk to it and hear the
// answer. A stand-in Claude Code runs the Chief of Staff, speech to text is stood in for
// (/api/transcribe answers what was said), and so is the Chief of Staff's answer (what /api/talk
// says it has written: talk-chief.mjs has the computer's side of Talk), and the device's voices (speechSynthesis: a Mac's, as Safari and as Chrome name them, and one
// Chrome would fetch from the internet). eSpeak NG on the computer is a stand-in script that
// writes a WAV (BRIDGE_ESPEAK); the natural voice (English's, Phonon) runs on the stand-in for it
// (stand-ins/phonon.mjs), its small fake model served from this computer. The one from before it, moving from it, and
// how each is chosen: voice-human.mjs.
//   Talk above the Chief of Staff's message box: held, Talk's card says it's listening; let go, what
//   was said goes to it (marked "(Said out loud)" by the computer); its answer is read aloud for the
//   ear (no Markdown, pane ids or links' addresses) by the device's own voice, never the internet
//   one; Stop, Again. Its instructions say how to answer out loud. Kept in the history as sent to the
//   Chief of Staff. Tapped: it listens on, saying to press it again. On a phone, held with a finger.
//   (Listening for a follow-up is turned off here: talk-chief.mjs has it.)
//   Interrupting: Esc stops it at once, and so does pressing Talk again (before it listens).
//   What's said of an answer (shared/talk/ear.js): whole sentences, versions, times, amounts, names, paths
//   and links as a person says them, code, tables, hashes and the end of a list left to the card, the
//   same sentences however much of it has come. The sound of each (server/voicesound.js): no quiet of
//   the engine's own at its ends, as loud as the next, no click.
//   Which voice (speak.js): one picked by hand; else the natural one the computer makes, once it's downloaded; else the
//   device's Premium or Enhanced one; never a basic one by surprise: with only that here, Talk's card
//   offers the download with its size, answers shown meanwhile, or the basic voice after all.
//   Settings › Meetings & Voice › Spoken Answers: the voices by name, each played with a button, the
//   natural ones first, the rest under More voices, and the pace. Novelty voices are left out, and
//   Chrome's two of one name listed once.
//   The natural voice, where it can run (the rules for each kind of computer): its size said before
//   anything downloads, and a sample of each to hear first; loaded while you're still talking; an answer made a sentence at a time and
//   played with the same pause between each; Esc fades it out at once. Its process stopping halfway: tried once more, then the
//   device's own voice reads the rest and says why. Removed: asked for again. With no voice of its own,
//   the device uses it rather than eSpeak NG.
//   A device with no voice of its own: the computer's eSpeak NG reads it (the words given as
//   words, never options); with neither, Talk shows the answer in its card and Settings says answers
//   stay in the chat.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, startSpeechModels, checks, until, sleep, browser, page, shot, noServiceWorker, TEST, OUT, redIn } from '../lib/harness.mjs'

const { ok, done } = checks('voice-chief')

// ---------- Where the natural voice can run: the rules, for every kind of computer ----------
process.env.BRIDGE_HOME = path.join(OUT, 'kits', 'voice-chief-rules')
const vs = await import('../../server/voicespeak.js')
for (const [what, m, shown, why] of [
  ['a Mac on Apple Silicon', { platform: 'darwin', arch: 'arm64', os: '26.1', memGB: 16 }, true],
  ['an Intel Mac', { platform: 'darwin', arch: 'x64', os: '15.4', memGB: 8 }, true],
  ['Windows x64', { platform: 'win32', arch: 'x64', memGB: 8 }, true],
  ['Linux x64 with glibc 2.35', { platform: 'linux', arch: 'x64', glibc: '2.35', memGB: 8 }, true],
  ['Linux x64 with glibc 2.31', { platform: 'linux', arch: 'x64', glibc: '2.31', memGB: 8 }, false, /glibc 2\.32 or later/],
  ['32-bit Arm Linux', { platform: 'linux', arch: 'arm', glibc: '2.36', memGB: 4 }, false, /no build for linux on arm/],
  ['a computer with 1 GB of memory', { platform: 'linux', arch: 'x64', glibc: '2.35', memGB: 1 }, false, /needs 2 GB of memory; this computer has 1 GB/],
]) {
  const r = vs.fitNatural(m)
  ok(r.ok === shown && (shown ? !r.why : why.test(r.why || '')), `${what}: the natural voice ${shown ? 'is offered' : 'isn\'t, and the diagnostics say why'}`, r)
}
ok(!vs.fitNatural({ platform: 'darwin', arch: 'x64', os: '14.7', memGB: 8 }, { probe: { ok: false, error: 'Symbol not found' } }).ok, 'nor where sherpa-onnx doesn\'t load')

// ---------- What's said of an answer, and its sound ----------
const { spoken: said1, forEar, forCard, pieces } = await import('../../shared/talk/ear.js')
const { ready: levelled, LOUD } = await import('../../server/voicesound.js')
{
  const year = new Date().getFullYear()
  for (const [written, heard] of [
    ['The fix is on `fix-talk`, in `src/voice/talk.js:42`.', 'The fix is on fix talk, in talk JS line 42.'],
    ['3.31.0-beta.2 is out, after v3.30.1. Node v22.19 runs it.', '3 point 31 beta 2 is out, after version 3 point 30 point 1. Node 22 point 19 runs it.'],
    ['Pushed b4c6ffde to `better-talk` (a1b2c3d).', 'Pushed the commit to better talk.'],
    ['PR #42 is open, #43 is merged: https://github.com/acme/shop/pull/44.', 'PR 42 is open, number 43 is merged: PR 44.'],
    ['It took 2h 14m, 145 MB and about 1.5s a page.', 'It took 2 hours 14 minutes, 145 megabytes and about 1.5 seconds a page.'],
    ['At 14:30, then 10:00 AM.', 'At 2:30 PM, then 10 AM.'],
    ['Spend is $3.2M, up from $450k; a run costs $3.40.', 'Spend is 3.2 million dollars, up from 450 thousand dollars; a run costs $3.40.'],
    ['10/12 tests passed — e.g. the refund one.', '10 of 12 tests passed, for example, the refund one.'],
    [`Due ${year}-12-30.`, 'Due December 30.'],
    ['**BLOCKED**: `payments (w1:2)` needs you ✅', 'Blocked: payments needs you.'],
    ['Is it done? No. No. 7 is left.', 'Is it done? No. Number 7 is left.'],
    ['Use VS Code vs. Vim.', 'Use VS Code versus Vim.'],
    ['Opus 5.6 did it in 3.5 percent of the time.', 'Opus 5.6 did it in 3.5 percent of the time.'],
  ]) ok(forEar(written, '') === heard && forEar(heard, '') === heard, `said the way a person says it: ${heard}`, [forEar(written, ''), forEar(heard, '')])
  const long = 'Two things need you:\n\n- **Payments**: the migration.\n- **Docs**: a title.\n- **Web**: a review.\n- four\n- five\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```js\nconst x = 1. \n```\nThe rest is running.'
  const l = said1(long)
  ok(l.say.map((x) => x.text).join(' ') === 'Two things need you. Payments: the migration. Docs: a title. Web: a review. The rest is running.' && l.left && /There's more in the chat\.$/.test(forEar(long)), 'a long list, a table and code aren\'t read out: its first three, and where the rest is', l)
  ok(forCard('## Now\n**Two agents need you.**\n- `payments (w1:2)` asks.\n- see [PR 42](https://x.dev/42), _soon_ (snake_case stays)') === 'Now\nTwo agents need you.\n• payments asks.\n• see PR 42, soon (snake_case stays)', 'and the card shows it as plain text: no Markdown marks, addresses or pane ids', forCard('## Now\n**Two agents need you.**\n- `payments (w1:2)` asks.\n- see [PR 42](https://x.dev/42), _soon_ (snake_case stays)'))
  ok(said1('Der Agent `fix-talk` (w1:2) ist um 14:30 fertig.', { lang: 'de' }).say[0].text === 'Der Agent fix-talk ist um 14:30 fertig.', 'another language: only what can\'t be read is taken out')
  // Whatever has been said stays said, wherever the answer had got to when it was looked at.
  let moved = 0
  for (const x of [long, 'It\'s on `fix-talk`, e.g. in 3.31.0. Dr. Lee said so at 14:30. Is that OK? Yes.', ANSWERED()]) {
    const all = said1(x).say.map((y) => y.text)
    for (let i = 0; i <= x.length; i++) { const some = said1(x.slice(0, i), { done: false }).say.map((y) => y.text); if (JSON.stringify(some) !== JSON.stringify(all.slice(0, some.length))) moved++ }
  }
  ok(moved === 0, 'as an answer is written, no sentence is said before it\'s finished or said again another way', moved)
  ok(JSON.stringify(pieces('Done. The export is ready. Shall I send it?')) === JSON.stringify([{ text: 'Done. The export is ready.', para: false }, { text: 'Shall I send it?', para: false }]), 'made a sentence at a time, a word on its own with the next')
}
function ANSWERED() { return 'The payments agent stopped at step 3. It wants `npm run migrate -- --dry` first.\n\nBilling: PR #42 waits for you.' }
{
  // Three sentences as the engine makes them: their own quiet around them, one three times as loud.
  const rate = 44100
  const made = (before, words, after, loud) => Float32Array.from({ length: Math.round((before + words + after) * rate) }, (_, i) => { const at = i / rate; return at < before || at > before + words ? 0.0002 * Math.sin(i) : loud * Math.sin(2 * Math.PI * 180 * at) })
  const sounds = [made(0.38, 1, 0.65, 0.08), made(0.22, 0.4, 0.3, 0.24), made(0.31, 2, 0.45, 0.12)].map((x) => levelled(x, rate))
  const look = (x) => { const n = 441; const f = []; for (let i = 0; i + n <= x.length; i += n) { let e = 0; for (let j = i; j < i + n; j++) e += x[j] * x[j]; f.push(Math.sqrt(e / n)) } const loud = f.filter((v) => v > 0.02); return { before: f.findIndex((v) => v > 0.02) * 10, after: [...f].reverse().findIndex((v) => v > 0.02) * 10, rms: Math.sqrt(loud.reduce((p, v) => p + v * v, 0) / loud.length), ends: Math.max(Math.abs(x[0]), Math.abs(x.at(-1))) } }
  const got = sounds.map(look)
  ok(got.every((g) => g.before <= 40 && g.after <= 100), 'the engine\'s own quiet (0.2 to 0.65 s) is off both ends of each sentence', got)
  ok(got.every((g) => Math.abs(20 * Math.log10(g.rms / LOUD)) < 1) && got.every((g) => g.ends < 0.001), 'each as loud as the next, within 1 dB, its ends faded to nothing', got)
}

const models = await startSpeechModels('voice-chief')
const kit = await startKit('voice-chief', { env: ({ bin }) => ({ ...models.env()({ bin }), CLAUDE_STAND_IN: 'fresh', BRIDGE_ESPEAK: path.join(bin, 'espeak-ng.cjs') }) })
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
// eSpeak NG: its arguments noted, a WAV (a tenth of a second of quiet) on its stdout.
kit.program('espeak-ng', `const fs = require('node:fs'); const path = require('node:path')
fs.appendFileSync(path.join(__dirname, 'espeak.log'), JSON.stringify(process.argv.slice(2)) + '\\n')
const n = 2205; const b = Buffer.alloc(44 + n * 2)
b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(22050, 24); b.writeUInt32LE(44100, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40)
process.stdout.write(b)`)
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const real = (errors) => errors.filter((e) => !/\/api\/\S+ due to access control checks/.test(e))
// What the stand-in engine was asked to read, since `from` lines of its log.
const sherpaLog = path.join(kit.bin, '..', 'sherpa.log')
const logLines = () => { try { return fs.readFileSync(sherpaLog, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }
const spoken = (from = 0) => logLines().slice(from).filter((x) => x.tts)

const ANSWER = '**Two agents need you.**\n- `payments (w1:2)` asks whether to run the migration.\n- billing (w2:1) is waiting on a review of [PR 42](https://github.com/acme/billing/pull/42).'
const HEARD = 'Two agents need you. payments asks whether to run the migration. billing is waiting on a review of PR 42.'
// All of it, as it's said: its first words ("Let me look.") and the answer, in the one look.
const HEARD_ALL = `Let me look. ${HEARD}`
const SAMPLE = 'Good morning. Two things are waiting on you, and everything else is moving.'
// A device whose own voice was picked by hand, as anyone's from before is.
const PICKED = { 'cc-voice': { voice: 'Samantha' } }
const MAC_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15'

// A page with the device's voices as given (null: none at all), what it says kept in __said, each
// sound the computer made and the page's mixer played in __sounds ({ start, dur, stopped }, on the mixer's own
// clock: the real one, muted), and the Chief of Staff's prompt and answer stood in for. o.ua: the browser it says it is.
const prompts = []
const open = (voices, o = {}) => page(b, kit.url, { ...o, before: async (ctx) => {
  await noServiceWorker(ctx)
  if (which === 'webkit') {
    await ctx.addInitScript(() => {
      const tone = async () => { const ac = new AudioContext(); const os = ac.createOscillator(); const dest = ac.createMediaStreamDestination(); os.connect(dest); os.start(); return dest.stream }
      Object.defineProperty(MediaDevices.prototype, 'getUserMedia', { value: tone, configurable: true, writable: true })
    })
  }
  await ctx.addInitScript(({ vs, ua }) => {
    window.__said = []
    window.__cancels = 0
    window.__sounds = []
    if (ua) { Object.defineProperty(Navigator.prototype, 'userAgent', { get: () => ua, configurable: true }); Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => 0, configurable: true }) }
    const list = (vs || []).map((v) => ({ voiceURI: v.name, lang: 'en-US', default: false, ...v }))
    const synth = {
      getVoices: () => list,
      speak: (u) => { window.__said.push({ text: u.text, voice: u.voice?.name || null, uri: u.voice?.voiceURI || null, rate: u.rate }); u.__t = setTimeout(() => u.onend?.(), 1500); synth.last = u },
      cancel: () => { window.__cancels++; if (synth.last) { clearTimeout(synth.last.__t); synth.last.onend?.() } },
      addEventListener() {}, removeEventListener() {},
    }
    Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true })
    // An utterance as the browser's, but taking these stand-in voices.
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; this.voice = null; this.rate = 1 } }
    // The sounds the computer made, as the mixer is given them (not the silent moment that lets a phone make sound later).
    const start = AudioBufferSourceNode.prototype.start
    const stop = AudioBufferSourceNode.prototype.stop
    AudioBufferSourceNode.prototype.start = function (at = 0) { if (this.buffer?.duration > 0.0002) { this.__s = { start: at, dur: this.buffer.duration, asked: this.context.currentTime }; window.__sounds.push(this.__s) } return start.call(this, at) }
    AudioBufferSourceNode.prototype.stop = function (at = 0) { if (this.__s) this.__s.stopped = this.context.currentTime; return stop.call(this, at) }
  }, { vs: voices, ua: o.ua || null })
  await ctx.route('**/api/transcribe', (route) => route.fulfill({ json: { text: o.said || "what's blocked" } }))
  await ctx.route('**/api/voice', (route) => route.fulfill({ json: { ready: true, model: true, missing: [] } }))
  if (o.noEspeak) await ctx.route('**/api/voice/speak', (route) => (route.request().method() === 'GET' ? route.fulfill({ json: { espeak: false, naturals: [] } }) : route.fallback()))
  // No eSpeak NG on the computer, the natural voice as it really is.
  if (o.onlyNatural) await ctx.route('**/api/voice/speak', async (route) => { if (route.request().method() !== 'GET') return route.fallback(); const r = await route.fetch(); await route.fulfill({ json: { ...(await r.json()), espeak: false } }) })
  // Talk (talk.js): what was said, and the Chief of Staff's answer to it, as written.
  await ctx.route(/\/api\/talk(\?.*)?$/, async (route) => {
    const rq = route.request()
    if (rq.method() === 'POST') { prompts.push(rq.postDataJSON().text); return route.fulfill({ json: { ok: true, paneId: 'w9:1', turn: `t${prompts.length}`, at: Date.now() } }) }
    const asked = /[?&]turn=/.test(rq.url()) && prompts.length
    return route.fulfill({ json: { chief: { paneId: 'w9:1', status: 'idle', queued: 0 }, sends: [], ...(asked ? { answer: { found: true, texts: ['Let me look.', ANSWER], doing: null } } : {}) } })
  })
} })
const LOCAL = [{ name: 'Samantha', localService: true, default: true }, { name: 'Google US English', localService: false }]
// A Mac's voices as Safari names them (each id says how good it is), and as Chrome and the desktop
// app do (names only: two of one voice named by their language).
const SAFARI = [
  { name: 'Samantha', voiceURI: 'com.apple.voice.compact.en-US.Samantha', localService: true, default: true },
  { name: 'Albert', voiceURI: 'com.apple.speech.synthesis.voice.Albert', localService: true, default: true },
  { name: 'Eddy (English (US))', voiceURI: 'com.apple.eloquence.en-US.Eddy', localService: true, default: true },
  { name: 'Ava', voiceURI: 'com.apple.voice.enhanced.en-US.Ava', localService: true, default: true },
  { name: 'Ava', voiceURI: 'com.apple.voice.premium.en-US.Ava', localService: true, default: true },
  { name: 'Google US English', localService: false },
]
const CHROME = [
  { name: 'Samantha', localService: true, default: true },
  { name: 'Bad News', localService: true },
  { name: 'Ava (English (United States))', localService: true },
  { name: 'Ava (English (United States))', localService: true },
  { name: 'Google US English', localService: false },
]
const toChief = async (p) => {
  await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
  await p.locator('.rail-chief').click()
  await p.locator('.ask-bar').waitFor({ timeout: 15000 })
}
const toSettings = async (p) => {
  await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
  await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'spoken-answers' } })))
  const sec = p.locator('.st-voice-out')
  await sec.waitFor({ timeout: 10000 })
  return sec
}
// Listening: the mic's sound has come (Talk's card says so). Nothing before that is recorded, and
// on a busy computer it can come a while after the press, so a hold is timed from then.
const listens = (p) => until(() => p.locator('.talk-card[data-mic="listening"]').count(), 5000, 50)
const card = (p) => p.locator('.talk-card')
const cardLine = (p) => p.locator('.talk-card .talk-line').innerText().catch(() => '')
const hold = async (p, el, ms = 1400) => {
  const r = await el.boundingBox()
  await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2)
  await p.mouse.down()
  await listens(p)
  await sleep(ms)
  await p.mouse.up()
}
const natural = () => kit.api('/voice/speak').then((s) => s.naturals[0])
// (Each sentence once: the natural voice's come in pieces, laid one right after another.)
const sounds = async (p) => { const out = []; for (const x of await p.evaluate(() => window.__sounds)) { const was = out.at(-1); if (was && Math.abs(was.start + was.dur - x.start) < 0.0005) { was.dur += x.dur; was.stopped = x.stopped } else out.push({ ...x }) } return out }
const names = (sec) => sec.locator('.voice-list').first().locator('.voice-name').allInnerTexts()
const picked = (sec) => sec.locator('.voice-row.on .voice-name').innerText({ timeout: 1500 }).catch(() => '')

try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/settings', { talk: { follow: false } }, 'PATCH')
  await kit.api('/agents/catalog')
  await kit.api('/chief/launch', {})
  ok(!!(await until(async () => ((await kit.api('/fleet')).agents || []).some((a) => a.chief), 30000, 500)), 'a stand-in Chief of Staff')
  const md = fs.readFileSync(path.join(kit.data, 'chief', 'CLAUDE.md'), 'utf8')
  ok(/## Said out loud/.test(md) && /\(Said out loud\)/.test(md) && /no lists, tables, headings, code, links or pane ids/.test(md), 'its instructions say how to answer what\'s said out loud: short, for the ear')

  for (const mode of ['light', 'dark']) {
    const { ctx, p, errors } = await open(LOCAL, { mode, store: PICKED })
    await toChief(p)
    const btn = p.locator('.ask-btn')
    ok(/Talk/.test(await btn.innerText()), `${mode}: Talk, above the Chief of Staff's message box`)
    // Held: Talk's card, listening.
    const r = await btn.boundingBox()
    await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2)
    await p.mouse.down()
    ok(!!(await until(async () => /Listening/.test(await cardLine(p)), 5000, 100)), `${mode}: held: Talk's card, listening`)
    await listens(p)
    await sleep(1200)
    await shot(p, `${tag}voice-chief-asking-${mode}`)
    await p.mouse.up()
    ok(!!(await until(() => prompts.at(-1) === "What's blocked.", 8000, 100)), `${mode}: let go: what was said goes to the Chief of Staff`, prompts.at(-1))
    const said = await until(() => p.evaluate(() => window.__said.filter((x) => x.text.trim()).at(-1)), 10000, 200)
    ok(said?.text === HEARD_ALL, `${mode}: its answer read aloud for the ear (no Markdown, pane ids or links' addresses)`, [said, await cardLine(p)])
    ok(said?.voice === 'Samantha', `${mode}: by the device's own voice, picked by hand, never one fetched from the internet`, said)
    ok(/Reading the answer aloud/.test(await cardLine(p)) && await p.locator('.talk-card .talk-stop').isVisible(), `${mode}: it says so, with Stop`)
    ok(/Two agents need you/.test(await p.locator('.talk-card .talk-answer').innerText().catch(() => '')), `${mode}: and shows it in the card`)
    await shot(p, `${tag}voice-chief-speaking-${mode}`)
    await p.locator('.talk-card .talk-stop').click()
    ok(await p.evaluate(() => window.__cancels) > 0 && !!(await until(() => p.locator('.talk-card .talk-again').isVisible(), 3000, 100)), `${mode}: Stop stops it; Again is there to hear it once more`)
    const n = await p.evaluate(() => window.__said.length)
    await p.locator('.talk-card .talk-again').click()
    ok(!!(await until(() => p.evaluate((k) => window.__said.length > k && window.__said.at(-1).text, n), 3000, 100)), `${mode}: Again: read once more`)
    if (mode === 'light') {
      // Esc while it reads: stopped at once.
      await until(() => p.locator('.talk-card .talk-stop').isVisible(), 3000, 100)
      const c0 = await p.evaluate(() => window.__cancels)
      await p.keyboard.press('Escape')
      ok(!!(await until(async () => (await p.evaluate(() => window.__cancels)) > c0 && !/Reading the answer aloud/.test(await cardLine(p)), 1000, 50)), 'Esc while it reads: it stops at once')
      // Talked again while it reads: stopped as the button goes down, before it listens.
      await p.locator('.talk-card .talk-again').click()
      await until(() => p.locator('.talk-card .talk-stop').isVisible(), 3000, 100)
      const c1 = await p.evaluate(() => window.__cancels)
      const n1 = await p.evaluate(() => window.__said.filter((x) => x.text.trim()).length)
      const r2 = await btn.boundingBox()
      await p.mouse.move(r2.x + r2.width / 2, r2.y + r2.height / 2)
      await p.mouse.down()
      ok((await p.evaluate(() => window.__cancels)) > c1, 'pressing Talk again while it reads stops it at once, before it listens')
      await listens(p)
      await sleep(1200)
      await p.mouse.up()
      ok(!!(await until(() => p.evaluate(([h, k]) => { const s = window.__said.filter((x) => x.text.trim()); return s.length > k && s.at(-1).text === h }, [HEARD_ALL, n1]), 10000, 200)), 'and then it listens, and the new answer is read')
    }
    ok(real(errors).length === 0, `${mode}: no page errors`, errors)
    await ctx.close()
  }
  const kept = await until(async () => (await kit.api('/dictations?limit=20')).items.find((x) => x.text === "What's blocked." || x.text === "What's blocked?"), 5000, 200)
  ok(kept?.how === 'sent' && kept.agent?.chief === true, 'kept in the history as sent to the Chief of Staff', kept)
  // Tapped (Enter on it, or let go before the mic was on): it listens on, and says to press it again
  // rather than to let go; pressed again, what was said goes.
  {
    const { ctx, p, errors } = await open(LOCAL, { said: 'anything new', store: PICKED })
    await toChief(p)
    await p.locator('.ask-btn').focus()
    await p.keyboard.press('Enter')
    await listens(p)
    const line = await cardLine(p)
    ok(/Listening… press Talk again when you're done/.test(line), 'tapped: it listens on, and says to press Talk again when you\'re done (not to let go)', line)
    const red = await redIn(p, '.talk-btn, .talk-card')
    ok(!red.length, 'listening isn\'t red: that\'s a meeting recording\'s', red)
    await shot(p, `${tag}talk-listening`)
    await sleep(1200)
    await p.keyboard.press('Enter')
    ok(!!(await until(() => prompts.at(-1) === 'Anything new.', 8000, 100)), 'pressed again: what was said goes to the Chief of Staff', prompts.at(-1))
    ok(real(errors).length === 0, 'no page errors', errors)
    await ctx.close()
  }

  // Only a basic voice here, none picked: never read with it by surprise. The card offers the natural
  // one, with its size, and shows the answer meanwhile.
  for (const mode of ['light', 'dark']) {
    const { ctx, p, errors } = await open(LOCAL, { mode })
    await toChief(p)
    await hold(p, p.locator('.ask-btn'))
    const offer = card(p).locator('.talk-voice')
    await offer.waitFor({ timeout: 5000 })
    const words = await offer.innerText()
    ok(/^To answer aloud, it needs a natural voice: one 72 MB download\.\s+Download\s+Hear it\s+Use the basic voice$/.test(words), `${mode}: only a basic voice here: the card offers the natural one in a line, with its size, or the basic one`, words)
    await until(async () => /Two agents need you/.test(await card(p).innerText()), 8000, 100)
    await sleep(1200)
    ok(!(await p.evaluate(() => window.__said.filter((x) => x.text.trim()).length)) && !(await sounds(p)).length && !models.asked.some((x) => x.model === 'phonon'), `${mode}: the answer is shown, not read in the basic voice, and nothing downloads until it's asked for`, await p.evaluate(() => window.__said))
    ok(/Two agents need you\.\n• payments asks whether to run the migration\.\n• billing is waiting on a review of PR 42\./.test(await card(p).locator('.talk-answer').innerText()), `${mode}: and it's shown as plain text`, await card(p).locator('.talk-answer').innerText())
    await shot(p, `${tag}talk-voice-offer-${mode}`)
    await offer.locator('.talk-voice-hear').click()
    const clip = await until(async () => (await sounds(p))[0], 4000, 50)
    ok(clip?.dur > 3 && clip.dur < 4.5 && !models.asked.some((x) => x.model === 'phonon'), `${mode}: Hear it: a few seconds of that voice, before any download`, clip)
    if (mode === 'light') {
      await offer.locator('.talk-plain').click()
      const s2 = await until(() => p.evaluate(() => window.__said.filter((x) => x.text.trim()).at(-1)), 5000, 100)
      ok(s2?.voice === 'Samantha' && !(await offer.count()) && await p.evaluate(() => JSON.parse(localStorage.getItem('cc-voice')).voice) === 'Samantha', 'Use the basic voice: it reads the answer, and stays picked', s2)
    }
    ok(real(errors).length === 0, `${mode}: no page errors`, errors)
    await ctx.close()
  }

  // The same on a phone, 390 and 320 px wide.
  {
    const { ctx, p, errors } = await open(LOCAL, { phone: true })
    const btn = p.locator('[data-tab="mate"]')
    await btn.waitFor({ timeout: 20000 })
    await btn.dispatchEvent('pointerdown', { button: 0, pointerType: 'touch', isPrimary: true, pointerId: 7 })
    await listens(p)
    await sleep(1400)
    await p.evaluate(() => window.dispatchEvent(new PointerEvent('pointerup', { button: 0, pointerType: 'touch', isPrimary: true, pointerId: 7 })))
    await card(p).locator('.talk-voice').waitFor({ timeout: 8000 })
    await until(async () => /Two agents need you/.test(await card(p).innerText()), 8000, 100)
    for (const width of [390, 320]) {
      await p.setViewportSize({ width, height: 760 })
      await sleep(300)
      const w = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth, Math.max(...[...document.querySelectorAll('.talk-card *')].map((x) => x.getBoundingClientRect().right))])
      ok(w[0] <= w[1] && w[2] <= w[1], `${width} px: the offer fits the phone`, w)
      await shot(p, `${tag}talk-voice-offer-${width}`)
    }
    ok(real(errors).length === 0, 'no page errors on the phone', errors)
    await ctx.close()
  }

  // Settings › Meetings & Voice › Spoken Answers: this device's own voices by name, each played with a button, and the pace.
  {
    const { ctx, p, errors } = await open(LOCAL, { store: PICKED })
    const sec = await toSettings(p)
    ok(JSON.stringify(await names(sec)) === '["Samantha"]' && await picked(sec) === 'Samantha' && /Natural voices 29 to choose from, made on your computer\. One download of 72 MB, from Hugging Face\./.test((await sec.locator('.st-natural-ask').innerText()).replace(/\n/g, ' ')), 'Settings › Meetings & Voice › Spoken Answers: this device\'s own voices (never the internet one), and the natural ones to download, with the size', await sec.innerText())
    // Each of them heard before the download, one at a time.
    const chips = sec.locator('.voice-chip')
    const all = (await natural()).voices
    ok(JSON.stringify(await sec.locator('.voice-chip:visible').allInnerTexts()) === JSON.stringify(all.filter((v) => v.best).map((v) => v.name)) && all.filter((v) => v.best).length === 6 && all[0].best, 'the best six of them have a sample to hear first, the one it reads with first of all', await sec.locator('.voice-chip:visible').allInnerTexts())
    await sec.locator('.st-natural-ask .voice-more > summary').click()
    ok(JSON.stringify(await sec.locator('.voice-chip:visible').allInnerTexts()) === JSON.stringify(all.map((v) => v.name)), 'and the other 23 under More voices', await sec.locator('.voice-chip:visible').allInnerTexts())
    await shot(p, `${tag}voice-settings-before-more`)
    await sec.locator('.st-natural-ask .voice-more > summary').click()
    await chips.nth(0).click()
    await until(async () => (await sounds(p)).length === 1, 4000, 50)
    await chips.nth(4).click()
    const two = await until(async () => { const s = await sounds(p); return s.length === 2 && s[0].stopped != null ? s : null }, 4000, 50)
    ok(!!two && two.every((s) => s.dur > 3 && s.dur < 4.5) && await chips.nth(4).getAttribute('aria-pressed') === 'true' && await chips.nth(0).getAttribute('aria-pressed') === 'false', 'played, one stopping the other', two)
    await chips.nth(4).click()
    ok(await until(async () => (await sounds(p))[1].stopped != null, 2000, 50) && !models.asked.some((x) => x.model === 'phonon'), 'pressed again it stops; nothing was downloaded')
    await sec.locator('.voice-pace select').selectOption('1.15')
    await sec.locator('.voice-play').first().click()
    const tst = await until(() => p.evaluate(() => window.__said.filter((x) => x.text.trim()).at(-1)), 3000, 100)
    ok(tst?.voice === 'Samantha' && tst.rate === 1.15 && tst.text === SAMPLE, 'played: a sentence, in that voice, at the pace picked', tst)
    await shot(p, `${tag}voice-settings-before`)
    ok(!!(await until(async () => await sec.locator('.voice-play[aria-label="Play Samantha"]').count() === 1, 4000, 100)), 'and its button is Play again once it\'s been heard')
    ok(real(errors).length === 0, 'no page errors', errors)
    await ctx.close()
  }

  // Nothing picked, a natural one on the device: it reads, as Safari names a Mac's voices and as Chrome does.
  {
    const { ctx, p, errors } = await open(SAFARI, { ua: MAC_UA })
    const sec = await toSettings(p)
    ok(JSON.stringify(await names(sec)) === '["Ava","Ava"]' && /Premium/.test(await sec.locator('.voice-about').first().innerText()) && await sec.locator('.voice-row').first().evaluate((x) => x.classList.contains('on')), 'Safari\'s names: Premium, then Enhanced, the Premium one read with', await names(sec))
    await sec.locator('.voice-more', { hasText: 'Samantha' }).locator('summary').click()
    const rest = await sec.locator('.voice-more .voice-name').allInnerTexts()
    ok(JSON.stringify(rest) === '["Samantha","Eddy (English (US))"]', 'the basic ones under More voices, the usual before the robotic; novelty voices and the internet one left out', rest)
    await sec.locator('.voice-play').first().click()
    const tst = await until(() => p.evaluate(() => window.__said.filter((x) => x.text.trim()).at(-1)), 3000, 100)
    ok(tst?.uri === 'com.apple.voice.premium.en-US.Ava', 'and played with it', tst)
    ok(real(errors).length === 0, 'no page errors', errors)
    await ctx.close()
  }
  {
    const { ctx, p, errors } = await open(CHROME, { ua: MAC_UA })
    await toChief(p)
    await hold(p, p.locator('.ask-btn'))
    const said = await until(() => p.evaluate(() => window.__said.filter((x) => x.text.trim()).at(-1)), 10000, 200)
    ok(said?.voice === 'Ava (English (United States))', 'Chrome\'s names: the voice with a Premium or Enhanced one installed (named by its language) reads, not the compact default', said)
    const sec = await toSettings(p)
    ok(JSON.stringify(await names(sec)) === '["Ava (English (United States))"]', 'listed once', await names(sec))
    ok(real(errors).length === 0, 'no page errors', errors)
    await ctx.close()
  }

  // No voice of its own: the computer's eSpeak NG, picked (the natural voice isn't downloaded yet).
  {
    const { ctx, p, errors } = await open(null, { store: { 'cc-voice': { voice: 'espeak' } } })
    await toChief(p)
    await hold(p, p.locator('.ask-btn'))
    ok(!!(await until(async () => (await sounds(p)).length > 0, 10000, 200)), 'a device with no voice of its own: the computer\'s eSpeak NG reads it, and it plays here')
    const log = fs.readFileSync(path.join(kit.bin, 'espeak.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    ok(log.at(-1).join(' ') === `-v en --stdout -- ${HEARD_ALL}`, 'the words given after --, as words, never options', log.at(-1))
    ok(real(errors).length === 0, 'no page errors', errors)
    await ctx.close()
  }
  // Neither: Talk still works, its answer shown in the card, saying why it isn't read.
  {
    const { ctx, p } = await open(null, { noEspeak: true })
    await toChief(p)
    await hold(p, p.locator('.ask-btn'))
    ok(!!(await until(async () => /Two agents need you/.test(await p.locator('.talk-card .talk-answer').innerText().catch(() => '')), 10000, 200)) && /no voice to read answers with/.test(await card(p).innerText()), 'with no voice anywhere: the answer is in Talk\'s card, and it says why it isn\'t read', await card(p).innerText().catch(() => ''))
    ok(!(await sounds(p)).length, 'and nothing is played')
    const sec = await toSettings(p)
    ok(/stay in the chat/.test(await sec.innerText()), 'and Settings says answers stay in the chat', await sec.innerText())
    await ctx.close()
  }
  // Only the natural voice, not downloaded yet: nothing reads until it is, and Settings says so.
  {
    const { ctx, p, errors } = await open(null, { onlyNatural: true })
    await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await p.locator('.rail-chief').click()
    await p.locator('textarea[data-composer]').first().waitFor({ timeout: 15000 })
    await sleep(800)
    ok(await p.locator('.ask-bar').count() === 1, 'only the natural voice, not downloaded: Talk is there all the same')
    const sec = await toSettings(p)
    ok(!(await sec.locator('.voice-row').count()) && /Until you download the natural voices or pick one here, answers are shown, not read aloud\./.test(await sec.innerText()), 'and Settings offers them, saying answers are shown until then', await sec.innerText())
    ok(real(errors).length === 0, 'no page errors', errors)
    await ctx.close()
  }

  // Downloaded from Talk's card: how far it's got, answers shown meanwhile, then read aloud.
  {
    const { ctx, p, errors } = await open(LOCAL)
    await toChief(p)
    await hold(p, p.locator('.ask-btn'))
    await until(async () => /Two agents need you/.test(await card(p).innerText()), 8000, 100)
    ok(!models.asked.some((x) => x.model === 'phonon') && !(await natural()).have, 'nothing has downloaded yet', models.asked)
    await card(p).locator('.talk-voice-get').click()
    const bar = await until(async () => /Downloading the voice: \d+%\. Answers show here until it's ready\./.test(await card(p).innerText().catch(() => '')), 5000, 20)
    ok(!!bar, 'Download: the card says how far it\'s got')
    ok(!!(await until(async () => (await natural()).have, 15000, 200)), 'it comes from where models come from, checked, and is there', await natural())
    ok(fs.existsSync(path.join(kit.data, 'models', 'phonon', 'model.q8.gguf')) && fs.existsSync(path.join(kit.data, 'models', 'phonon', 'zoey.safetensors')), 'in the data folder\'s models, beside the speech models')
    ok(!!(await until(async () => /The voice is ready\. What comes next is read aloud\./.test(await card(p).innerText()), 6000, 100)) && !(await card(p).locator('.talk-voice').count()) && !(await sounds(p)).length, 'ready: said, and what was already answered isn\'t read all of a sudden', await card(p).innerText())
    const from = logLines().length
    await hold(p, p.locator('.ask-btn'))
    ok(!!(await until(async () => (await sounds(p)).length >= 2, 10000, 100)) && !(await p.evaluate(() => window.__said.filter((x) => x.text.trim()).length)) && spoken(from).every((x) => x.sid === 'micah'), 'the next answer is read with it, never the basic one', spoken(from))
    ok(real(errors).length === 0, 'no page errors', errors)
    await ctx.close()
  }

  // The natural voices, each played with a button.
  {
    const { ctx, p, errors } = await open(LOCAL)
    const sec = await toSettings(p)
    ok(JSON.stringify(await names(sec)) === '["Micah","Easton","Everly","Zoey","Maeve","Imogen"]' && await picked(sec) === 'Micah', 'the natural voices by name, six of them, the first one read with', await names(sec))
    await sec.locator('.voice-more > summary').click()
    const rest = await sec.locator('.voice-more .voice-name').allInnerTexts()
    ok(rest.length === 24 && rest[0] === 'Juniper' && rest.at(-1) === 'Samantha', 'the other 23 and this device\'s basic one under More voices', rest)
    const from = logLines().length
    await sec.locator('.voice-play[aria-label="Play Easton"]').click()
    ok(await sec.locator('.voice-play[aria-label="Stop Easton"]').count() === 1, 'playing: its button is Stop')
    const heard = await until(() => (spoken(from).length && spoken(from)), 8000, 100)
    ok(!!(await until(async () => (await sounds(p)).length > 0, 8000, 50)) && heard[0].tts.startsWith('Good morning.') && heard[0].sid === 'easton' && heard[0].speed === 0, 'made on the computer, played here, at the usual pace', heard)
    ok(await picked(sec) === 'Micah', 'playing one doesn\'t pick it')
    await sec.locator('.voice-row', { hasText: 'Easton' }).locator('input').check()
    await sec.locator('.voice-pace select').selectOption('1.15')
    ok(await picked(sec) === 'Easton' && await p.evaluate(() => { const v = JSON.parse(localStorage.getItem('cc-voice')); return v.voice === 'natural' && v.natural === 'phonon:easton' && v.rate === 1.15 }), 'picked, with the pace', await p.evaluate(() => localStorage.getItem('cc-voice')))
    const from2 = logLines().length
    await until(async () => await sec.locator('.voice-play[aria-label="Play Juniper"]').count() === 1, 3000, 50)
    await sec.locator('.voice-play[aria-label="Play Juniper"]').click()
    const h2 = await until(() => spoken(from2)[0], 5000, 100)
    ok(h2?.sid === 'juniper' && h2.speed === -0.14, 'another played, at the pace picked', h2)
    await sec.scrollIntoViewIfNeeded()
    await shot(p, `${tag}voice-settings`)
    ok(real(errors).length === 0, 'no page errors', errors)
    await ctx.close()
  }
  // In the dark, and on a phone.
  for (const [name, o] of [['dark', { mode: 'dark' }], ['phone', { phone: true }]]) {
    const { ctx, p, errors } = await open(LOCAL, { ...o, store: { 'cc-voice': { voice: 'natural', natural: 'phonon:hugh' } } })
    if (o.phone) await p.waitForSelector('.tabbar button', { timeout: 15000 })
    else await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'spoken-answers' } })))
    const sec = p.locator('.st-voice-out')
    await sec.locator('.voice-row').first().waitFor({ timeout: 10000 })
    ok(await picked(sec) === 'Hugh', `${name}: the one picked before is that voice still`, await picked(sec))
    await sec.locator('.voice-list').first().scrollIntoViewIfNeeded()
    await sleep(500)
    const w = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
    ok(w[0] <= w[1], `${name}: nothing wider than the window`, w)
    await shot(p, `${tag}voice-settings-${name}`)
    ok(real(errors).length === 0, `${name}: no page errors`, errors)
    await ctx.close()
  }

  // Talked to, with the natural voice: loaded while you talk, made a sentence at a time and played
  // here with the same pause between each; Esc fades it out at once, and nothing more is played.
  {
    const store = { 'cc-voice': { voice: 'natural', natural: 'phonon:maeve' } }
    const { ctx, p, errors } = await open(LOCAL, { store })
    await toChief(p)
    await kit.api('/footprint/let-go', { kind: 'voice' })
    const from = logLines().length
    await hold(p, p.locator('.ask-btn'))
    ok(!!(await until(async () => (await sounds(p)).length === 4, 12000, 100)), 'talked to: the natural voice reads all four sentences here', await sounds(p))
    const heard = spoken(from).filter((x) => x.tts !== 'Yes.')
    ok(JSON.stringify(heard.map((x) => x.tts)) === JSON.stringify(['Let me look.', 'Two agents need you.', 'payments asks whether to run the migration.', 'billing is waiting on a review of PR 42.']) && heard.every((x) => x.sid === 'maeve'), 'the answer for the ear, a sentence at a time', heard)
    const all = await sounds(p)
    const gaps = all.slice(1).map((x, i) => Math.round((x.start - all[i].start - all[i].dur) * 1000))
    ok(gaps.every((g) => g === 280 || g === 500), 'the same pause after each, to the millisecond, longer before a new thought', gaps)
    console.log(`     pauses between sentences: ${gaps.join(', ')} ms`)
    await p.locator('.talk-card .talk-again').waitFor({ timeout: 8000 })
    await p.locator('.talk-card .talk-again').click()
    const n = await until(async () => { const x = await sounds(p); return x.length > all.length && x.length }, 5000, 50)
    ok(/Reading the answer aloud/.test(await cardLine(p)), 'Again: and it says so')
    await p.keyboard.press('Escape')
    const cutAt = await sounds(p)
    const quiet = await until(async () => !/Reading the answer aloud/.test(await cardLine(p)), 1000, 50)
    // (The first sentence is 0.3 s: on a busy computer it may have ended by itself before Esc. Then none comes after it.)
    await sleep(1200)
    const later = await sounds(p)
    ok(!!quiet && cutAt.length < all.length * 2 && later.length === cutAt.length, 'Esc: it stops at once, with the rest not read', later.slice(all.length))
    await sleep(1500)
    ok((await sounds(p)).length === n && await p.evaluate(() => window.__said.filter((x) => x.text.trim()).length) === 0, 'and nothing more is played', await sounds(p))
    ok(real(errors).length === 0, 'no page errors', errors)
    await ctx.close()
  }
  // Not working, tried twice: the device's own voice reads it, and says why.
  {
    const fail = path.join(kit.bin, '..', 'phonon-is', 'fail')
    fs.mkdirSync(path.dirname(fail), { recursive: true })
    fs.writeFileSync(fail, '')
    const { ctx, p, errors } = await open(LOCAL, { store: { 'cc-voice': { voice: 'natural' } } })
    await toChief(p)
    await hold(p, p.locator('.ask-btn'))
    const said = await until(() => p.evaluate(() => window.__said.filter((x) => x.text.trim()).at(-1)), 10000, 200)
    ok(said?.text === HEARD_ALL && said.voice === 'Samantha', 'the natural voice failing: the device\'s own voice reads it instead', said)
    const line = await until(async () => { const l = await card(p).innerText().catch(() => ''); return /stopped working/.test(l) ? l : null }, 5000, 100)
    ok(/The natural voice stopped working \(stand-in: the voice failed\), so this device's own voice is reading/.test(line || ''), 'and says why', line)
    fs.rmSync(fail)
    ok(real(errors).length === 0, 'no page errors', errors)
    await ctx.close()
  }
  // Its process ended between two sentences (a crash): started again by itself, and nothing is missed.
  {
    const { ctx, p, errors } = await open(LOCAL, { store: { 'cc-voice': { voice: 'natural' } } })
    await toChief(p)
    await hold(p, p.locator('.ask-btn'))
    await until(async () => (await sounds(p)).length === 1, 10000, 20)
    const pid = logLines().filter((x) => x.loadTts).at(-1)?.pid
    process.kill(pid, 'SIGKILL')
    ok(!!(await until(async () => (await sounds(p)).length === 4, 12000, 100)) && !(await p.evaluate(() => window.__said.filter((x) => x.text.trim()).length)) && !/stopped working/.test(await card(p).innerText()), 'its process gone halfway: started again, every sentence read, by the same voice', await sounds(p))
    ok(real(errors).length === 0, 'no page errors', errors)
    await ctx.close()
  }
  // No voice of its own, the natural voice downloaded: it reads, not eSpeak NG.
  {
    const before = fs.readFileSync(path.join(kit.bin, 'espeak.log'), 'utf8')
    const { ctx, p, errors } = await open(null, { phone: true, said: 'anything for me' })
    const from = logLines().length
    const btn = p.locator('[data-tab="mate"]')
    await btn.waitFor({ timeout: 15000 })
    await btn.dispatchEvent('pointerdown', { button: 0, pointerType: 'touch', isPrimary: true, pointerId: 6 })
    await listens(p)
    await sleep(1400)
    await p.evaluate(() => window.dispatchEvent(new PointerEvent('pointerup', { button: 0, pointerType: 'touch', isPrimary: true, pointerId: 6 })))
    ok(!!(await until(async () => (await sounds(p)).length >= 2, 10000, 100)) && spoken(from).length >= 2 && fs.readFileSync(path.join(kit.bin, 'espeak.log'), 'utf8') === before, 'a phone with no voice of its own: the computer\'s natural voice reads it, played on the phone, not eSpeak NG', spoken(from))
    ok(real(errors).length === 0, 'no page errors', errors)
    await ctx.close()
  }
  // Removed: asked for again, never the basic voice by surprise.
  {
    const { ctx, p, errors } = await open(LOCAL, { store: { 'cc-voice': { voice: 'natural' } } })
    const sec = await toSettings(p)
    await sec.locator('.voice-engine button').click()
    ok(!!(await until(async () => !(await natural()).have && !fs.existsSync(path.join(kit.data, 'models', 'phonon')), 5000, 200)), 'Remove the download: it\'s gone')
    ok(!!(await until(async () => await sec.locator('.st-natural-ask').count() === 1 && await picked(sec) === '', 3000, 100)), 'offered again, and nothing else picked for you', await sec.innerText())
    ok(real(errors).length === 0, 'no page errors', errors)
    await ctx.close()
  }

  // On a phone: the Chief tab, held with a finger.
  {
    const { ctx, p, errors } = await open(LOCAL, { phone: true, said: 'anything for me', store: PICKED })
    await p.waitForSelector('.tabbar button', { timeout: 15000 })
    const btn = p.locator('[data-tab="mate"]')
    await btn.waitFor({ timeout: 15000 })
    await btn.dispatchEvent('pointerdown', { button: 0, pointerType: 'touch', isPrimary: true, pointerId: 5 })
    await listens(p)
    await sleep(1400)
    await p.evaluate(() => window.dispatchEvent(new PointerEvent('pointerup', { button: 0, pointerType: 'touch', isPrimary: true, pointerId: 5 })))
    ok(!!(await until(() => prompts.at(-1) === 'Anything for me.', 8000, 100)) && !!(await until(() => p.evaluate((h) => window.__said.at(-1)?.text === h, HEARD_ALL), 10000, 200)), 'on a phone: held with a finger, asked, and the answer read aloud', prompts.at(-1))
    const w = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
    ok(w[0] <= w[1], 'nothing wider than the phone', w)
    await shot(p, `${tag}voice-chief-phone`)
    ok(real(errors).length === 0, 'no page errors on the phone', errors)
    await ctx.close()
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await b.close()
  kit.stop()
  models.stop()
}
process.exit(done().fail ? 1 : 0)
