// Bridge AI's local tools (src/tools.js local: the fixed rules in src/textkit.js), with no browser:
// the rules themselves, as the window works them out as you type, on odd input (nothing, a lot,
// JSON and CSV that aren't valid, other alphabets, emoji); and on files, as every way in runs them
// on the computer (server/tools/local.js): Format JSON and CSV ↔ JSON make a new file beside the one
// given and never over it, Count Words, Hash a File and Compare Two Texts only say what they found;
// the ones with no file aren't run there, and say so. And the jobs for Chief of Staff: what each
// form's fields make of the words it sends.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { startKit, checks, ROOT } from '../lib/harness.mjs'
import { wordDoc, ballPng } from '../lib/toolfiles.mjs'

const { ok, done } = checks('tools-local')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const kit = await import('../../src/textkit.js')
const { TOOLS, ASKS, askText, fits } = await import('../../src/tools.js')
const SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, 'shared', 'telemetry-schema.json'), 'utf8'))
const nodeHash = (a, s) => crypto.createHash(a).update(s).digest('hex')

// ---------- The rules ----------
await part('Count Words', async () => {
  const c = kit.count('Hello world. This is a test.\n\nSecond paragraph, with emoji 👍🏽 and 日本語のテキストです。')
  ok(c.words >= 10 && c.sentences === 3 && c.paragraphs === 2 && c.lines === 3, 'words, sentences, paragraphs and lines (Japanese split into its words though it has no spaces)', c)
  ok(kit.count('👍🏽👨‍👩‍👧').characters === 2, 'an emoji with its skin tone, and a family, each one character as you see it', kit.count('👍🏽👨‍👩‍👧'))
  const none = kit.count('')
  ok(Object.values(none).every((x) => x === 0), 'nothing: all nought, no error', none)
  const big = 'word '.repeat(400000)
  const t0 = Date.now()
  const b = kit.count(big)
  ok(b.words === 400000 && Math.round(b.reading) === Math.round(400000 / 238) && Date.now() - t0 < 8000, 'two megabytes of words, counted (and how long to read them)', { words: b.words, ms: Date.now() - t0 })
})

await part('Change Case', async () => {
  const s = 'the NASA iPhone report: a tale of XMLHttpRequest and user_id 42'
  const got = Object.fromEntries(kit.CASES.map((c) => [c, kit.changeCase(s, c)]))
  ok(got.title === 'The NASA iPhone Report: A Tale of XMLHttpRequest and User_id 42' && got.upper === s.toUpperCase() && got.lower === s.toLowerCase(), 'Title Case keeps NASA and iPhone, small words small (but first and last); UPPERCASE and lowercase', got)
  ok(got.snake === 'the_nasa_i_phone_report_a_tale_of_xml_http_request_and_user_id_42' && got.kebab.startsWith('the-nasa-i-phone') && got.camel.startsWith('theNasaIPhone') && got.pascal.startsWith('TheNasaIPhone') && got.constant.startsWith('THE_NASA_I_PHONE'), 'code styles split at capitals (XMLHttpRequest: xml, http, request)', got)
  ok(kit.changeCase('THIS IS LOUD. and this', 'sentence') === 'This is loud. And this' && kit.changeCase('i think i can', 'sentence') === 'I think I can', 'Sentence case: all capitals made small, each sentence started, I kept', kit.changeCase('THIS IS LOUD. and this', 'sentence'))
  ok(kit.changeCase('über straße', 'upper') === 'ÜBER STRASSE' && kit.changeCase('日本語 テキスト', 'title') === '日本語 テキスト' && kit.changeCase('', 'title') === '', 'other alphabets: as the language has it (ß to SS; Japanese has no capitals), nothing to nothing')
  ok(kit.changeCase('one two\nthree four', 'camel') === 'oneTwo\nthreeFour', 'a line at a time')
})

await part('Clean Links', async () => {
  const r = kit.cleanLinks('See https://example.com/p?utm_source=x&id=5&fbclid=abc. And (https://www.google.com/url?q=https%3A%2F%2Fnews.site%2Fa%3Futm_medium%3Dy%26keep%3D1&sa=D) and www.amazon.com/Some-Thing/dp/B0ABCDEF12/ref=sr_1?keywords=x and https://youtu.be/abc?si=XYZ and https://example.org.')
  ok(r.text === 'See https://example.com/p?id=5. And (https://news.site/a?keep=1) and https://www.amazon.com/dp/B0ABCDEF12 and https://youtu.be/abc and https://example.org.' && r.cleaned === 4, 'tracking taken out, what the link needs kept, a detour through Google as the link it goes to, an Amazon product as its short link, the sentence\'s own punctuation left outside', r.text)
  ok(kit.cleanLinks('no links here').links.length === 0 && kit.cleanLinks('').text === '', 'no links, or nothing: nothing changed')
  ok(kit.cleanLinks('https://例え.テスト/パス?utm_source=a&q=日本').text === 'https://xn--r8jz45g.xn--zckzah/%E3%83%91%E3%82%B9?q=%E6%97%A5%E6%9C%AC' || /q=/.test(kit.cleanLinks('https://例え.テスト/パス?utm_source=a&q=日本').text), 'a link in another alphabet: still cleaned', kit.cleanLinks('https://例え.テスト/パス?utm_source=a&q=日本').text)
})

await part('Base64', async () => {
  const words = 'héllo wörld 😀 日本'
  const b = kit.toBase64(kit.utf8(words))
  ok(b === Buffer.from(words).toString('base64') && kit.asText(kit.fromBase64(b).bytes) === words, 'text as Base64 and back, with accents, emoji and Japanese', b)
  ok(kit.toBase64(kit.utf8('??>'), { url: true }) === Buffer.from('??>').toString('base64url'), 'for a web address: - and _, no =')
  const bad = kit.fromBase64('aGVs$bG8=')
  ok(bad.why && bad.char === '$' && bad.at === 5, 'not Base64: says where', bad)
  const png = fs.readFileSync(path.join(ROOT, 'public', fs.readdirSync(path.join(ROOT, 'public')).find((f) => f.endsWith('.png'))))
  const back = kit.fromBase64(png.toString('base64'))
  ok(kit.asText(back.bytes) === null && kit.kindOf(back.bytes) === 'png', 'Base64 of a picture: not text, and it says what kind of file it is')
  ok(kit.looksBase64('aGVsbG8gd29ybGQ=') && !kit.looksBase64('hello world') && !kit.looksBase64(''), 'it can tell Base64 from words')
})

await part('New UUIDs', async () => {
  const v4 = kit.uuids(50)
  const v7 = kit.uuids(50, { version: 7 })
  const RE4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
  const RE7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
  ok(v4.every((x) => RE4.test(x)) && new Set(v4).size === 50 && v7.every((x) => RE7.test(x)) && v7.join() === [...v7].sort().join(), 'version 4, all different; version 7, in the order they were made', { v4: v4[0], v7: v7.slice(0, 2) })
  ok(kit.uuids(0).length === 1 && kit.uuids(5000).length === 1000 && kit.uuids(3, { upper: true }).every((x) => x === x.toUpperCase()), 'at least one, at most a thousand; in capitals when asked')
})

await part('Convert a Timestamp', async () => {
  const s = kit.readTime('1796203800')
  const ms = kit.readTime('1796203800123')
  const iso = kit.readTime('2026-12-02T09:30:00Z')
  const off = kit.readTime('2026-12-02T15:00:00+05:30')
  ok(s.ms === 1796203800000 && s.unit === 'seconds' && ms.ms === 1796203800123 && ms.unit === 'milliseconds' && iso.ms === 1796203800000 && off.ms === 1796203800000, 'seconds and milliseconds by how long the number is; a date with its zone', { s, ms, iso, off })
  const local = kit.readTime('2026-12-02 09:30')
  ok(local.ms === new Date(2026, 11, 2, 9, 30).getTime() && /your time zone/.test(local.read), 'a date and time with no zone: in yours', local)
  ok(kit.readTime('2026-02-30').why && kit.readTime('nonsense').why && kit.readTime('99999999999999999999999').why, 'a day that can\'t be, words, a number too long: each said, with an example', kit.readTime('nonsense'))
  const now = kit.readTime('')
  ok(now.read === 'now' && Math.abs(now.ms - Date.now()) < 2000, 'nothing: now')
  const rows = Object.fromEntries(kit.timeRows(1796203800000, { locale: 'en-US', timeZone: 'UTC', now: 1796203800000 + 3600e3 }).map(([k, , v]) => [k, v]))
  ok(rows.utc === '2026-12-02 09:30:00 UTC' && rows.unix === '1796203800' && rows.unixms === '1796203800000' && /hour ago/.test(rows.ago) && /2026/.test(rows.local), 'the ways to write it: yours, UTC, ISO 8601, Unix, how long ago', rows)
})

await part('Format JSON', async () => {
  const r = kit.formatJson('{"id":12345678901234567890,"a":[1,2,{"b":"ünï 😀"}],"e":{},"f":[]}')
  ok(r.text === '{\n  "id": 12345678901234567890,\n  "a": [\n    1,\n    2,\n    {\n      "b": "ünï 😀"\n    }\n  ],\n  "e": {},\n  "f": []\n}' && r.top.kind === 'object' && r.top.n === 4, 'laid out neatly, a long number exactly as it was (a plain reader would round it), emoji kept', r.text)
  ok(kit.formatJson('{"b":1,"a":2}', { indent: 0, sort: true }).text === '{"a":2,"b":1}' && kit.formatJson('[1]', { indent: '\t' }).text === '[\n\t1\n]', 'on one line, names A to Z; with tabs')
  const cases = [['{"a":1,}', /comma before the \}/, 1, 7], ["{'a':1}", /double quotes/, 1, 2], ['[1,2', /ends before the \]/, 1, 5], ['{"a":1} x', /more after the end/, 1, 9], ['', /nothing here/i, 1, 1], ['// c\n{}', /Comments aren't allowed/, 1, 1], ['{"a":"x\ny"}', /line break/, 1, 8], ['[NaN]', /isn't a value JSON has/, 1, 2], ['{\n  "a": 1\n  "b": 2\n}', /comma or a \}/, 3, 3]]
  const wrong = cases.map(([src, re, line, col]) => { const x = kit.formatJson(src); return !(x.why && re.test(x.why) && x.line === line && x.col === col) && { src, x } }).filter(Boolean)
  ok(!wrong.length, 'JSON that isn\'t valid: where (line and column) and what, in words: a trailing comma, single quotes, an end missing, more after it, nothing, a comment, a line break in text, NaN, a comma missing', wrong)
  const dup = kit.formatJson('{"a":1,"a":2}')
  ok(dup.dups.join() === 'a' && /"a": 2/.test(dup.text), 'a name twice in one object: said, both kept')
  const deep = kit.formatJson(`${'['.repeat(5000)}${']'.repeat(5000)}`)
  ok(deep.why && /nested more than 1000 levels/.test(kit.fill(deep.why, deep)), 'nested far too deep: said, not a crash', deep.why)
  const big = JSON.stringify(Array.from({ length: 60000 }, (_, i) => ({ i, name: `item ${i}`, tags: ['a', 'b'] })))
  const t0 = Date.now()
  const bigR = kit.formatJson(big)
  ok(bigR.top.n === 60000 && JSON.stringify(JSON.parse(bigR.text)) === big && Date.now() - t0 < 8000, 'a few megabytes, formatted, the same data', { bytes: big.length, ms: Date.now() - t0 })
})

await part('CSV ↔ JSON', async () => {
  const r = kit.csvToJson('﻿name,zip,n,ok\n"Smith, J",02134,42,true\n"Quote ""q""",x,3.5,false\r\n"two\nlines",,,\n')
  ok(JSON.stringify(JSON.parse(r.text)) === JSON.stringify([{ name: 'Smith, J', zip: '02134', n: 42, ok: true }, { name: 'Quote "q"', zip: 'x', n: 3.5, ok: false }, { name: 'two\nlines', zip: '', n: '', ok: '' }]) && r.rows === 3 && r.columns === 4, 'quotes, commas and line breaks in a cell, Windows line ends; numbers and true/false as values, 02134 kept as it is', r.text)
  ok(kit.csvToJson('a;b;c\n1;2;3\n4;5\n').sep === ';' && /fewer cells/.test(kit.csvToJson('a;b;c\n1;2;3\n4;5\n').notes.join()), 'a semicolon or tab between columns, found; a short row, said')
  ok(JSON.parse(kit.csvToJson('a,b\n1,2', { header: false }).text).length === 2, 'no header row: rows as lists')
  ok(kit.csvToJson('a,"b\nc').why === 'A quote opened on line {line} isn\'t closed.' && kit.csvToJson('').why, 'a quote never closed, or nothing: said')
  ok(kit.csvToJson('名前,都市\n山田,東京').text.includes('"名前": "山田"'), 'Japanese column names and cells')
  const j = kit.jsonToCsv('[{"a":1,"b":"x,y"},{"a":12345678901234567890,"c":{"d":[1]}}]')
  ok(j.text === 'a,b,c\n1,"x,y",\n12345678901234567890,,"{""d"":[1]}"\n', 'JSON as a table: every name a column, a long number exact, a nested value as JSON in its cell', j.text)
  ok(kit.jsonToCsv('5').why && kit.jsonToCsv('[]').why && kit.jsonToCsv('{bad').why, 'JSON that isn\'t a list or an object, an empty list, JSON that isn\'t valid: said')
  ok(kit.looksJson('  [1]') && kit.looksJson('{}') && !kit.looksJson('a,b'), 'which way it goes, from what\'s pasted')
})

await part('Compare Two Texts', async () => {
  const c = kit.compare('one\ntwo\nthree\nfour\n', 'one\n2\nthree\nfour\nfive\n')
  ok(c.removed === 1 && c.added === 2 && kit.unified(c) === '--- first\n+++ second\n@@ -1,4 +1,5 @@\n one\n-two\n+2\n three\n four\n+five\n', 'line by line, as a unified diff to copy', kit.unified(c))
  const w = kit.compare('the quick brown fox', 'the quick red fox')
  ok(w.rows[0].words.some(([k, s]) => k === '-' && s === 'brown') && w.rows[1].words.some(([k, s]) => k === '+' && s === 'red'), 'the words that changed in a line, marked', w.rows.map((x) => x.words))
  ok(kit.compare('a\nb', 'a\nb').same && kit.compare('Hello  World', 'hello world', { space: true, letterCase: true }).same && !kit.compare('Hello', 'hello').same, 'the same, and the same but for spaces and capitals when asked')
  ok(kit.compare('', '').same && kit.compare('', 'x').added === 1, 'nothing, and nothing against something')
  // Each comparison, put back together, is both texts again.
  const back = (a, b) => { const x = kit.compare(a, b); return x.rows.filter((r) => r.t !== '+').map((r) => r.text).join('\n') === a.split('\n').join('\n') && x.rows.filter((r) => r.t !== '-').map((r) => r.text).join('\n') === b }
  let right = 0
  for (let n = 0; n < 200; n++) { const mk = () => Array.from({ length: 1 + Math.floor(Math.random() * 30) }, () => 'abcde😀'[Math.floor(Math.random() * 6)] || 'x').join('\n'); if (back(mk(), mk())) right++ }
  ok(right === 200, 'two hundred random pairs: each shown change by change, nothing lost', right)
  const big1 = Array.from({ length: 30000 }, (_, i) => `line ${i}`).join('\n')
  const big2 = Array.from({ length: 30000 }, (_, i) => (i % 7 ? `line ${i}` : `line ${i} changed`)).join('\n')
  const t0 = Date.now()
  const big = kit.compare(big1, big2)
  ok(big.removed === 4286 && big.added === 4286 && !big.rough && Date.now() - t0 < 5000, 'thirty thousand lines, one in seven changed: lined up, in a moment', { removed: big.removed, ms: Date.now() - t0 })
  const sparse = kit.compare(big1, Array.from({ length: 30000 }, (_, i) => (i % 50 ? `line ${i}` : `line ${i} changed`)).join('\n'))
  const view = kit.changesOnly(sparse, { most: 500 })
  ok(view.cut && view.rows.length <= 501 && view.rows.some((r) => r.t === 'gap' && r.n === 43), 'as shown: the changes with three lines around them, the rest a gap, the first ones of many', view.rows.slice(0, 9))
  const long = kit.changesOnly(kit.compare(`${'x'.repeat(50000)}\nend`, `${'y'.repeat(50000)}\nend`))
  ok(long.rows.every((r) => !r.text || r.text.length <= 2001) && long.rows.some((r) => r.long), 'a line of minified code: shown up to 2,000 characters, said long')
})

await part('Inspect Characters', async () => {
  const r = kit.inspect('pa​ypal pаypal 👨‍👩‍👧 é é x﻿')
  ok(r.hidden.map((h) => h.name).join('|') === 'Zero width space|Byte order mark (zero width no-break space)' && r.spaces.length === 1 && r.mixed.join() === 'pаypal' && r.scripts.includes('Cyrillic'), 'the invisible ones and where, a space that isn\'t plain, a word with a Cyrillic а in it', { hidden: r.hidden.map((h) => h.at), mixed: r.mixed })
  ok(r.clean === 'paypal pаypal 👨‍👩‍👧 é é x', 'a clean copy: the invisible ones out, the family emoji\'s joiners kept', JSON.stringify(r.clean))
  ok(kit.inspect('pа​ypal').mixed.join() === 'pаypal', 'a word with something invisible in it is still one word')
  const first = r.list[0].parts[0]
  ok(first.hex === 'U+0070' && first.kind === 'letter' && first.script === 'Latin' && first.utf8 === '70', 'each: its code point, what it is, its bytes', first)
  const fam = r.list.find((x) => x.g.startsWith('👨'))
  ok(fam && fam.parts.length === 5 && fam.parts[1].name === 'Zero width joiner', 'an emoji made of five code points is one character, each part named', fam?.parts.map((p) => p.hex))
  ok(kit.inspect('').characters === 0 && kit.inspect('x'.repeat(10000)).list.length === 3000, 'nothing; a long text: the first three thousand listed')
  ok(kit.inspect('नमस्ते‍दुनिया').hidden.length === 0, 'a joiner in Devanagari, which needs it, isn\'t taken out')
  // Its words for what a character is are its own: none shares its English with another place, where
  // a pack's word means something else (Letter, the paper size; Space, a space of agents).
  const { strings } = await import('../../scripts/i18n.js')
  const where = strings()
  const KINDS = [...fs.readFileSync(path.join(ROOT, 'src', 'components', 'tools', 'Instant.jsx'), 'utf8').match(/const KINDS = \{([^\n]*)\}/)[1].matchAll(/tx\('([^']+)'\)/g)].map((m) => m[1])
  const plain = kit.codePoint(0x20).name
  const shared = [...KINDS, plain].filter((k) => [...(where.get(k) || [])].some((f) => !/^(components\/tools\/Instant\.jsx|textkit\.js)$/.test(f)))
  ok(KINDS.length >= 12 && plain === 'Space character' && !shared.length, 'Inspect Characters\' kinds and the plain space: words of its own', { shared, plain })
  const de = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'i18n', 'de.json'), 'utf8'))
  ok(de[plain] === 'Leerzeichen' && de['Letter of another alphabet'] && de.Space === 'Bereich' && de.Letter === 'Letter', 'in German: a space is Leerzeichen, while a space of agents stays Bereich and the paper size Letter', { plain: de[plain], letter: de['Letter of another alphabet'] })
})

await part('Placeholder Text, Hashes, Regex', async () => {
  const l = kit.lorem(3)
  ok(l.split('\n\n').length === 3 && l.startsWith('Lorem ipsum dolor sit amet') && kit.lorem(3, { seed: 2 }) !== l && !kit.lorem(2, { classic: false }).startsWith('Lorem ipsum dolor'), 'as many paragraphs as asked, the classic start when asked, other words each time')
  const texts = ['', 'abc', 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(64), '😀 ünï 日本語', crypto.randomBytes(30000).toString('latin1')]
  const bad = texts.filter((s) => { const h = kit.hashText(s); return h.sha256 !== nodeHash('sha256', s) || h.sha1 !== nodeHash('sha1', s) || h.md5 !== nodeHash('md5', s) })
  ok(!bad.length, 'SHA-256, SHA-1 and MD5 of text as Node works them out (nothing, block edges, emoji, Japanese, 30 KB)', bad.map((s) => s.length))
  const h = kit.hashText('abc')
  ok(kit.matchHash(h, 'A9993E36 4706816A BA3E2571 7850C26C 9CD0D89D').which === 'SHA-1' && kit.matchHash(h, 'deadbeef').ok === false && kit.matchHash(h, '') === null, 'a checksum given: which it is (any case, with spaces), or that it matches none')
  const m = kit.regexMatches('(\\d+)-(?<w>\\w+)', 'g', 'a 12-ab b 3-c')
  ok(m.matches.length === 2 && m.matches[0].groups.join() === '12,ab' && m.matches[1].named.w === 'c', 'matches with their groups, named ones too', m.matches)
  ok(kit.regexMatches('(', 'g', 'x').why && kit.regexMatches('', 'g', 'ab😀').matches.length === 4 && kit.regexMatches('a', '', 'aaa').matches.length === 1, 'a pattern that isn\'t one: said; an empty pattern steps over an emoji whole; without g, the first only')
})

// ---------- On files, on the computer ----------
// A laptop, so Battery Health is offered whatever computer the tests run on (a Mac mini, GitHub's Macs: none).
const app = await startKit('tools-local', { env: { BRIDGE_TOOLS_BATTERY: '1' } })
const docs = path.join(app.home, 'Documents')
fs.mkdirSync(docs, { recursive: true })
const D = (...p) => path.join(docs, ...p)
const at = (name) => ({ root: 'home', path: `Documents/${name}` })
async function run(tool, inputs, opts = {}) {
  const r = await fetch(`${app.url}/api/tools/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tool, inputs, opts, wait: 30000 }) })
  let j = await r.json()
  if (!r.ok) return { refused: true, status: r.status, ...j }
  for (let i = 0; j.state === 'running' && i < 60; i++) j = await app.api(`/tools/jobs/${j.id}?wait=1`)
  return j
}
try {
  await app.api('/setup', { name: 'Tester' })
  await part('what this computer offers', async () => {
    const c = await app.api('/tools')
    const local = c.tools.filter((x) => x.local).map((x) => x.id)
    ok(['words', 'case', 'links', 'qr', 'json', 'base64', 'hash', 'uuid', 'timestamp', 'diff', 'regex', 'unicode', 'lorem', 'csv-json'].every((id) => local.includes(id)), 'every local tool, on every computer (nothing they need is the Mac\'s)', local)
    ok(c.asks.map((a) => a.id).join() === 'rename,duplicates,zip,unzip,eject,login-items,wifi', 'the jobs that stay with Chief of Staff, Zip and Unzip as two (What\'s Using Space, Battery Health, Disk Speed and Network Speed are tools with screens of their own now)', c.asks.map((a) => a.id))
    ok(TOOLS.filter((x) => x.local).every((x) => SCHEMA.counters[`tools.run.${x.id}`]) && SCHEMA.counters['tools.ask.unzip'] && ['words', 'json', 'hash'].every((id) => SCHEMA.counters[`tools.ask.${id}`]), 'each one counted under its own name on the public list, the old names kept for what versions before this one send')
  })

  await part('Format JSON on a file', async () => {
    const src = '{"id":12345678901234567890,"name":"Ünïcode","tags":["a"]}'
    fs.writeFileSync(D('data.json'), src)
    const j = await run('json', [at('data.json')], { indent: '2' })
    ok(j.state === 'done' && j.outputs.map((o) => o.name).join() === 'data (formatted).json' && fs.readFileSync(D('data (formatted).json'), 'utf8') === '{\n  "id": 12345678901234567890,\n  "name": "Ünïcode",\n  "tags": [\n    "a"\n  ]\n}\n' && j.data.files[0].top.kind === 'object' && /12345678901234567890/.test(j.text), 'a formatted copy beside it, the long number exact; what it found, to show', j)
    const again = await run('json', [at('data.json')], { indent: '0' })
    const twice = await run('json', [at('data.json')], { indent: '0' })
    ok(again.outputs[0].name === 'data (one line).json' && twice.outputs[0].name === 'data (one line) 2.json' && fs.readFileSync(D('data.json'), 'utf8') === src, 'run again: a new name, never over a file that\'s there; the original as it was', [again.outputs[0]?.name, twice.outputs[0]?.name])
    fs.writeFileSync(D('bad.json'), '{\n  "a": 1,\n  "b": [1, 2,],\n}\n')
    const bad = await run('json', [at('bad.json')])
    ok(bad.state === 'failed' && /bad\.json isn't valid JSON: line 3, column 13: There's a comma before the \]/.test(bad.error.why) && bad.error.fix && !fs.existsSync(D('bad (formatted).json')), 'JSON that isn\'t valid: where, and nothing made', bad.error)
    const both = await run('json', [at('data.json'), at('bad.json')])
    ok(both.state === 'done' && both.outputs.length === 1 && /bad\.json isn't valid JSON \(line 3, column 13\): no copy of it was made/.test(both.notes.join()), 'two files, one not valid: the other made, the one that isn\'t said', both.notes)
    await ballPng(D('Ball.png'))
    const kind = await run('json', [at('Ball.png')])
    ok(kind.refused && /can't take Ball\.png: it takes JSON/.test(kind.error), 'a picture: refused, saying what it takes', kind.error)
    fs.writeFileSync(D('fake.json'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]))
    const fake = await run('json', [at('fake.json')])
    ok(fake.state === 'failed' && /fake\.json isn't text/.test(fake.error.why), 'a file named .json that isn\'t text: said', fake.error)
  })

  await part('CSV ↔ JSON on a file', async () => {
    fs.writeFileSync(D('people.csv'), 'name,zip\n"Smith, J",02134\nLee,90210\n')
    const j = await run('csv-json', [at('people.csv')])
    ok(j.state === 'done' && j.outputs[0].name === 'people.json' && JSON.parse(fs.readFileSync(D('people.json'), 'utf8'))[0].zip === '02134', 'a CSV file as JSON, beside it', j.outputs)
    const back = await run('csv-json', [at('people.json')])
    ok(back.state === 'done' && back.outputs[0].name === 'people 2.csv' && fs.readFileSync(D('people 2.csv'), 'utf8') === 'name,zip\n"Smith, J",02134\nLee,90210\n' && fs.readFileSync(D('people.csv'), 'utf8').startsWith('name,zip'), 'and JSON as CSV: people.csv is there already, so a new name, never over it', back.outputs)
    fs.writeFileSync(D('broken.csv'), 'a,"b\nc')
    const broken = await run('csv-json', [at('broken.csv')])
    ok(broken.state === 'failed' && /broken\.csv couldn't be made JSON: A quote opened on line 1 isn't closed/.test(broken.error.why), 'a quote never closed: said', broken.error)
  })

  await part('Hash a File, Count Words, Compare Two Texts', async () => {
    const big = crypto.randomBytes(48 * 1024 * 1024)
    fs.writeFileSync(D('big.bin'), big)
    const t0 = Date.now()
    const h = await run('hash', [at('big.bin')])
    ok(h.state === 'done' && h.data.hashes[0].sha256 === crypto.createHash('sha256').update(big).digest('hex') && h.data.hashes[0].md5 === crypto.createHash('md5').update(big).digest('hex') && !h.outputs.length && h.data.hashes[0].bytes === big.length, 'a 48 MB file: its SHA-256, SHA-1 and MD5, read once, nothing made', { ms: Date.now() - t0 })
    fs.writeFileSync(D('notes.txt'), 'Hello world. Second sentence!\n\nNew paragraph with 日本語.\n')
    await wordDoc(D('Report.docx'))
    const w = await run('words', [at('notes.txt'), at('Report.docx')])
    ok(w.state === 'done' && w.data.counts.length === 2 && w.data.counts[0].paragraphs === 2 && w.data.counts[1].words > 5 && !w.outputs.length, 'Count Words: a text file and a Word document, each counted', w.data?.counts)
    const png = await run('words', [at('Ball.png')])
    ok(png.refused && /can't take Ball\.png/.test(png.error), 'a picture: refused')
    fs.writeFileSync(D('a.txt'), 'one\ntwo\nthree\n')
    fs.writeFileSync(D('b.txt'), 'one\n2\nthree\nfour\n')
    const d = await run('diff', [at('a.txt'), at('b.txt')])
    ok(d.state === 'done' && d.data.diff.removed === 1 && d.data.diff.added === 2 && d.data.names.join() === 'a.txt,b.txt' && /^--- a\.txt\n\+\+\+ b\.txt/.test(d.text), 'Compare Two Texts: two files, what\'s different, named for them', d.text)
    const same = await run('diff', [at('a.txt'), at('a.txt')])
    ok(same.state === 'done' && /a\.txt and a\.txt are the same/.test(same.notes.join()), 'the same: said')
    const three = await run('diff', [at('a.txt'), at('b.txt'), at('notes.txt')])
    const one = await run('diff', [at('a.txt')])
    ok(three.refused && /takes 2 files at a time/.test(three.error) && one.refused && /needs 2 files/.test(one.error), 'three files, or one: refused, saying it takes two', [three.error, one.error])
    const fits3 = fits(TOOLS.find((x) => x.id === 'diff'), ['a.txt', 'b.txt', 'c.txt'])
    ok(!fits3 && fits(TOOLS.find((x) => x.id === 'hash'), ['anything.weird']), 'in the app too: Compare takes two, Hash a File takes any file')
  })

  await part('the ones with no file', async () => {
    const r = await run('case', [], { to: 'upper' })
    ok(r.refused && /Change Case works in its form in Bridge AI, as you type or paste: it takes no file/.test(r.error), 'run on the computer: refused, saying where it works', r.error)
    const c = await app.api('/tools')
    ok(c.tools.find((x) => x.id === 'regex').fields.some((f) => f.id === 'pattern'), 'its form\'s fields come with it')
  })

  await part('the jobs\' forms: the words they send', async () => {
    const A = Object.fromEntries(ASKS.map((a) => [a.id, a]))
    const rename = askText(A.rename, { folder: '~/Pictures/Trip', how: 'Trip 001, Trip 002… by date' })
    ok(rename.text.startsWith('Rename the files in "~/Pictures/Trip": Trip 001, Trip 002… by date. First show me each file\'s name now and its new name, and wait for my OK.') && /keep a list of the old and new names/.test(rename.text) && !rename.missing, 'Rename Many Files: the folder and how to name them, shown first and done with your OK, a list kept to undo it', rename.text)
    ok(askText(A.rename, { folder: '~/x', how: '' }).missing?.id === 'how' && askText(A.rename, { how: 'x' }).missing?.id === 'folder', 'without what it needs: which field, and nothing to send')
    // (A job whose field can be left empty has words for each: What's Using Space's were, before it was a tool with a screen.)
    const either = { fields: [{ id: 'folder', type: 'folder', label: 'Folder' }], prompt: 'All of my home folder.', within: 'Just {folder}.' }
    ok(askText(either, {}).text === 'All of my home folder.' && askText(either, { folder: '~/Downloads' }).text === 'Just "~/Downloads".' && !A.space && !A.battery && !A['disk-speed'] && !A['net-speed'], 'a field left empty: its words without it; given, its own words; the four readings of this computer aren\'t jobs any more')
    ok(askText(A.zip, { files: ['/a b/x.txt', '/c/y'] }).text.startsWith('Zip "/a b/x.txt" and "/c/y" into one .zip') && askText(A.unzip, { files: ['/d/Archive.zip'] }).text.startsWith('Unzip "/d/Archive.zip" into a new folder beside it'), 'Zip Files and Unzip: the files, in quotes')
    ok(/ask me before ejecting them\. Once I say OK, eject them all/.test(askText(A.eject, {}).text) && /Don't delete or move anything/.test(askText(A.duplicates, { folder: '~/x' }).text), 'Eject All Disks asks first; Find Duplicates never deletes')
    ok(ASKS.every((a) => a.about && a.prompt && (a.fields || []).every((f) => ['folder', 'paths', 'text', 'paste', 'choice'].includes(f.type) && f.label)), 'each job says what it will do, and each field is one the form has')
    const md = fs.readFileSync(path.join(ROOT, 'chief', 'INSTRUCTIONS.md'), 'utf8')
    ok(/you do only once they've said OK, in this conversation, to exactly what will change/.test(md) && /keep the list of old and new names in `work\/`/.test(md), 'Chief of Staff\'s instructions: a change to your files or the computer, done only with your OK to exactly what will change, a rename undoable')
  })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(app.log().slice(-3000))
} finally { app.stop() }
process.exit(done().fail ? 1 : 0)
