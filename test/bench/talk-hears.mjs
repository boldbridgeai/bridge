// How well a conversation hears you, beside a dictation: the same speech given to both, and what each makes of it.
//
//   node test/bench/talk-hears-speech.mjs <voices> <speech> --python <Python>      the speech, once
//   node test/bench/talk-hears.mjs <speech> [--model <folder>] [--only <regex>] [--part 1/8] [--threads 4] [--json out.json]
//   node test/bench/talk-hears.mjs --sum <out.json...>                             what several of those come to
//
// The page and the server are the real ones, on a stand-in microphone (lib/talksound.mjs): nothing is recorded or
// played. A dictation gives the speech model all of a recording at once; a conversation gives it what the page cuts.
// Of each clip (talk-hears.json): the messages the Chief of Staff got for it, the ms from the last word till its text was
// there and till it was sent, and the seconds of speech that weren't in what the model was given.
//
// --model: Parakeet's folder (tokens.txt, encoder.int8.onnx, decoder.int8.onnx, joiner.int8.onnx), used by the app's own
// speech process (server/asr-worker.js), with the same names to listen for: then the words that are off, against what was
// said and against the dictation's. Nothing is written into that folder. Without it, the words are those that were in the
// sound, however it was cut, and the model is taken to need 80 ms and 30 ms a second of sound.
import fs from 'node:fs'
import path from 'node:path'
import { fork } from 'node:child_process'
import { startKit, until, sleep, browser, page, noServiceWorker, TEST, ROOT, OUT } from '../lib/harness.mjs'
import { talkSound, talkStandIn } from '../lib/talksound.mjs'
import { RATE, D, clip } from './talk-hears-clips.mjs'
import { clean, makeNames } from '../../shared/dictation/clean.js'

const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null }
// ---------- How far off the words are ----------
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')
const TENS = 'zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')
const inWords = (n) => (n < 20 ? ONES[n] : n < 100 ? TENS[Math.floor(n / 10)] + (n % 10 ? ` ${ONES[n % 10]}` : '')
  : n < 1000 ? `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` and ${inWords(n % 100)}` : ''}`
    : n < 1e6 ? `${inWords(Math.floor(n / 1000))} thousand${n % 1000 ? ` ${n % 1000 < 100 ? 'and ' : ''}${inWords(n % 1000)}` : ''}` : String(n))
// (Written either way, it's the same words.)
const plain = (s) => String(s).toLowerCase().replace(/['’]/g, '').replace(/(\d),(\d{3})/g, '$1$2').replace(/\$(\d+)/g, '$1 dollars').replace(/(\d+)(st|nd|rd|th)\b/g, '$1')
  .replace(/\bfourteenth\b/g, '14').replace(/\d+/g, (n) => ` ${inWords(Number(n))} `).replace(/\bok\b/g, 'okay').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean)
function off(want, got) {
  const a = plain(want)
  const b = plain(got)
  let row = [0, ...b.map((_, i) => i + 1)]
  a.forEach((w, i) => { const next = [i + 1]; b.forEach((g, j) => next.push(Math.min(row[j] + (w === g ? 0 : 1), row[j + 1] + 1, next[j] + 1))); row = next })
  return { wrong: row.at(-1), of: a.length }
}
const nearest = (c, got) => [c.text, ...(c.or || [])].map((w) => off(w, got)).sort((a, b) => a.wrong - b.wrong)[0]

// ---------- What it comes to ----------
const mid = (l) => { const s = l.filter((x) => x != null).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : '-' }
const most = (l) => { const s = l.filter((x) => x != null); return s.length ? Math.max(...s) : '-' }
const share = (l) => { const n = l.reduce((a, x) => a + (x?.of || 0), 0); return n ? `${(100 * l.reduce((a, x) => a + (x?.wrong || 0), 0) / n).toFixed(1)}%` : '-' }
function sum(rows, took) {
  const cols = [
    ['clips', (l) => l.length],
    ['in 2+ messages', (l) => l.filter((r) => r.messages > 1).length],
    ['left in halves', (l) => l.filter((r) => r.final > 1).length],
    ['not heard, most', (l) => { const x = most(l.map((r) => r.missing)); return x === '-' ? x : `${x.toFixed(2)} s` }],
    ['text after', (l) => `${mid(l.map((r) => r.textAfter))} ms`],
    ['sent after', (l) => `${mid(l.filter((r) => r.chief).map((r) => r.after))} ms`],
    ['Talk: off', (l) => share(l.map((r) => r.talk))],
    ...(rows.some((r) => r.dictation) ? [['dictation: off', (l) => share(l.map((r) => r.dictation))], ['Talk to dictation', (l) => share(l.map((r) => r.apart))], ['same words', (l) => `${l.filter((r) => r.apart?.wrong === 0).length}/${l.length}`], ['dictation after', (l) => `${mid(l.map((r) => r.dictation?.ms))} ms`]] : []),
  ]
  const lines = [['', ...cols.map(([k]) => k)], ...[...new Set(rows.map((r) => r.kind)), null].map((kind) => { const l = rows.filter((r) => !kind || r.kind === kind); return [kind || 'all', ...cols.map(([, f]) => String(f(l)))] })]
  const wide = lines[0].map((_, i) => Math.max(...lines.map((l) => l[i].length)))
  console.log(`\n${lines.map((l) => l.map((x, i) => (i ? x.padStart(wide[i]) : x.padEnd(wide[i]))).join('  ')).join('\n')}`)
  if (took.length) console.log(`\nThe model: ${mid(took.map(([, ms]) => ms))} ms a time (median), ${(took.reduce((a, [, ms]) => a + ms, 0) / took.reduce((a, [s]) => a + s, 0)).toFixed(0)} ms a second of sound`)
}
if (process.argv[2] === '--sum') {
  const all = process.argv.slice(3).map((f) => JSON.parse(fs.readFileSync(f, 'utf8')))
  sum(all.flatMap((x) => x.rows), all.flatMap((x) => x.took))
  process.exit(0)
}

// ---------- What's said ----------
const SPEECH = process.argv[2]
if (!SPEECH || !fs.existsSync(SPEECH)) { console.error('Which folder has the speech? (talk-hears-speech.mjs makes it.)'); process.exit(1) }
const only = arg('--only') ? new RegExp(arg('--only')) : null
const [part, parts] = (arg('--part') || '1/1').split('/').map(Number)
// (Each part has some of every kind.)
const clips = D.clips.filter((c) => !only || only.test(c.kind)).filter((_, i) => i % parts === part - 1).map((c) => clip(SPEECH, c))

// ---------- The model ----------
let asked = 0
const waiting = new Map()
let worker = null
let model = null
if (arg('--model')) {
  const from = path.resolve(arg('--model'))
  // (The speech process writes a word list beside the model: so a folder of links to its files.)
  const dir = fs.mkdtempSync(path.join(OUT, 'talk-hears-model-'))
  const files = { tokens: 'tokens.txt', encoder: 'encoder.int8.onnx', decoder: 'decoder.int8.onnx', joiner: 'joiner.int8.onnx' }
  for (const f of Object.values(files)) fs.symlinkSync(path.join(from, f), path.join(dir, f))
  model = { key: 'talk-hears', id: 'talk-hears', dir, files, hotwords: true }
  worker = fork(path.join(ROOT, 'server/asr-worker.js'), [], { serialization: 'advanced', stdio: ['ignore', 'ignore', 'inherit', 'ipc'] })
  worker.on('message', (m) => { const w = waiting.get(m.id); waiting.delete(m.id); if (w) { if (m.error) w[1](new Error(m.error)); else w[0](m) } })
  worker.on('exit', () => { for (const [, no] of waiting.values()) no(new Error('the speech process stopped')) })
}
const took = [] // [seconds of sound, ms]
const hear = (pcm) => new Promise((yes, no) => { const id = ++asked; waiting.set(id, [yes, no]); worker.send({ id, model, pcm, hotwords: D.names, threads: Number(arg('--threads')) || 4 }) })
async function ears(buf, x) {
  const pcm = new Int16Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length))
  x.speech = speech(pcm)
  if (!model) { await sleep(80 + pcm.length / RATE * 30); x.at = Date.now(); return x.text }
  const r = await hear(pcm)
  took.push([pcm.length / RATE, r.ms])
  x.text = r.text
  x.at = Date.now()
  return r.text
}
if (model) await hear(new Int16Array(RATE)) // (loaded)

// ---------- What it was given ----------
// Seconds of it that are speech, by loudness; and in all the model was given of a clip, each part of it once.
const speech = (pcm) => { let n = 0; for (let i = 0; i + 160 <= pcm.length; i += 160) { let e = 0; for (let k = 0; k < 160; k++) e += pcm[i + k] ** 2; if (Math.sqrt(e / 160) > 90) n++ } return n / 100 }
const given = (heard) => {
  const all = heard.findLast((x) => x.all)
  if (all) return all.speech
  const parts = {}
  for (const x of heard) parts[`${x.turn} ${x.from}`] = Math.max(parts[`${x.turn} ${x.from}`] || 0, x.speech || 0)
  return Object.values(parts).reduce((a, x) => a + x, 0)
}

// ---------- A conversation ----------
const standIn = await talkStandIn({ ears })
const kit = await startKit('talk-hears', { env: { BRIDGE_TALK_STAND_IN: standIn.url, BRIDGE_TALK_QUIET_MS: '60000' }, config: { aiConsent: { anthropic: { name: 'Anthropic', at: new Date().toISOString(), device: 'Phone', via: 'Claude Code' } } } })
kit.program('claude', `require(process.argv.includes('--include-partial-messages') ? ${JSON.stringify(path.join(TEST, 'stand-ins/talk-claude.cjs'))} : ${JSON.stringify(path.join(TEST, 'stand-ins/helper-claude.cjs'))})`)
fs.writeFileSync(path.join(kit.home, 'claude-paste-from'), '1')
fs.writeFileSync(path.join(kit.home, 'quick.json'), JSON.stringify({ first: 350, per: 25, other: 'PASS', answers: [
  ['blocked', 'Nothing is blocked right now. The payments agent is still working on the refund test, and has been for a while now.'],
  ['payments agent doing', 'Payments is still working on the refund test.'],
  ['waiting for me', 'Nobody is waiting for you.'],
  ['most tokens', 'The web agent, by a good deal.'],
] }))
const got = () => { try { return fs.readFileSync(path.join(kit.home, 'chief-got.log'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((x) => x.text.startsWith('(Said out loud)')).map((x) => ({ text: x.text.slice(16).split('\n')[0], instead: /takes that one's place/.test(x.text) })) } catch { return [] } }
const { b } = await browser()
const rows = []
try {
  await kit.api('/setup', { name: 'Tester' })
  for (const term of D.names) await kit.api('/meetings/memory', { term })
  const w = await kit.api('/dictation/words')
  const names = makeNames(w.terms) // (a dictation's own tidying, as the page does it: src/dictation/controller.js)
  await kit.api('/agents/catalog')
  await kit.api('/chief/launch', {})
  await until(async () => ((await kit.api('/fleet')).agents || []).find((a) => a.chief), 30000, 500)
  for (const c of clips) {
    const { ctx, p } = await page(b, kit.url, { before: async (x) => { await noServiceWorker(x); await talkSound(x, { standIn, leak: c.over ? 0.04 : 0 }) } })
    const T = (f, a) => p.evaluate(f, a)
    await p.locator('.topbar .talk-btn').click({ timeout: 20000 })
    await p.locator('.talk-card[data-state="listening"]').waitFor({ timeout: 10000 })
    await sleep(900)
    if (c.over) { await T(() => window.__talk.say("what's blocked?")); await until(() => T(() => window.__talk.sounding()), 6000, 25); await sleep(1300) }
    const n = got().length
    const h = standIn.heard.length
    const times = (await T(() => window.__talk.times)).length
    const b64 = Buffer.from(c.pcm.buffer, c.pcm.byteOffset, c.pcm.byteLength).toString('base64')
    const said = await T(([pcm, words, end]) => { const x = window.__talk.sound(pcm, words); return { ...x, to: x.at + end * 1000, wall: performance.timeOrigin + x.at + end * 1000 } }, [b64, c.words, c.end])
    await sleep(c.pcm.length / RATE * 1000)
    // (All that comes of it: nothing new for a while.)
    let sent = []
    for (let was = '', since = Date.now(), t0 = since; Date.now() - since < 3000 && Date.now() - t0 < 14000; await sleep(100)) { sent = await T(() => window.__talk.sent); const now = JSON.stringify([sent, got().length, await T(() => window.__talk.times.length)]); if (now !== was) { was = now; since = Date.now() } }
    const msgs = got().slice(n)
    const quick = (await T(() => window.__talk.times)).slice(times).filter((x) => x.by === 'quick')
    // What it has in the end: each message, but the ones a later one took the place of. A quick answer had the words
    // the page last asked with.
    const last = msgs.reduce((l, m) => [...(m.instead ? l.slice(0, -1) : l), m.text], [])
    const heard = standIn.heard.slice(h)
    const text = last.length ? last.join(' ') : await T(() => document.querySelector('.tk-you')?.innerText || '')
    const gone = sent.filter((x) => x.at > said.from)
    // (The text it goes by: all of it heard at once, where that came in time, else the last part's.)
    const norm = (x) => plain(x).join(' ')
    const used = heard.findLast((x) => x.at && x.all && norm(text).endsWith(norm(x.text))) || heard.findLast((x) => x.at && !x.all && x.text)
    const row = {
      kind: c.kind, said: c.text, messages: msgs.length || (quick.length ? 1 : 0), quick: quick.length, halves: Math.max(0, last.length - 1) + msgs.filter((m) => !m.instead).slice(0, -1).filter((_, i) => msgs[i + 1].instead).length, final: last.length || 1,
      textAfter: used ? Math.round(used.at - said.wall) : null,
      after: gone.length ? Math.round(gone.at(-1).at - said.to) : quick.length ? Math.round(quick.at(-1).sound) : null, chief: !!gone.length,
      text, talk: nearest(c, text), missing: c.noise || c.behind || c.over ? null : Math.max(0, speech(c.pcm) - given(heard)),
      looks: heard.map((x) => [x.all ? 'all' : 'part', Number((x.secs ?? (x.to - x.from) / RATE).toFixed(2)), x.text]),
    }
    if (model) { const r = await hear(c.pcm); const d = clean(r.text, { cleanup: true, atFiles: true, names, heard: w.heard || [] }); row.dictation = { text: d, ms: r.ms, ...nearest(c, d) }; row.apart = off(d, text) }
    rows.push(row)
    console.log(`${row.kind.padEnd(16)} ${String(row.messages).padStart(2)} message${row.messages === 1 ? ' ' : 's'} ${String(row.after ?? '-').padStart(5)} ms  ${row.missing == null ? '   -' : row.missing.toFixed(2)} s not heard  ${row.talk.wrong}/${row.talk.of} words off${row.dictation ? ` (dictation ${row.dictation.wrong}, apart ${row.apart.wrong})` : ''}  ${msgs.map((m) => `${m.instead ? '⟲ ' : ''}${m.text}`).join(' | ') || `(quick) ${text}`}${row.dictation && row.apart.wrong ? `\n${''.padEnd(17)}dictation: ${row.dictation.text}` : ''}`)
    await ctx.close()
    await sleep(1200)
  }
} finally {
  await b.close()
  await kit.stop()
  standIn.close()
  worker?.kill()
  if (model) fs.rmSync(model.dir, { recursive: true, force: true })
}

sum(rows, took)
if (arg('--json')) fs.writeFileSync(arg('--json'), JSON.stringify({ rows, took }, null, 1))
process.exit(0)
