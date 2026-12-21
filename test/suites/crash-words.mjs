// What a crash report carries of the server's log and of the error itself: nothing of yours. A crash
// report sent by itself (on unless turned off, with no click) has the last lines of the server's log
// and the error that crashed it, and an error's words can hold anything: a file's name, a folder's,
// a meeting's title (JSON.parse even quotes what it read). With no browser, a server of its own:
//   its data folder moved to a folder with your name in it: the log says it's a folder of its own;
//   Back Up to a Folder to a folder of yours that's gone: the log says why in codes;
//   a bot named by you, and a path with spaces in its names (as a line of the log not written here
//   could say it, quoted as Node writes one, or not): taken out by name and as a path;
//   then the server crashed by an error whose words are yours, and started again: the report it
//   sends by itself (to a stand-in crash server) has the error as codes, and none of these words;
//   Report on GitHub, which you read first, has none of them in the log's lines either.
//   a bot with Bridge AI's own name (a new bot's): Bridge AI's words stay as they are;
//   a file of yours Express couldn't send (an error a route passes on): the log says so in codes;
//   then, in the window, errors whose stacks are in Bridge AI's built code at different places: each
//   goes by itself, as its own; one whose message has a line made to look like a log line's, or a
//   built file's name, and a frame from another site: none of that is in what goes.
// And the log lines that write an error which a test can't make carry your words (the summary's
// after-steps, action items handed on, a meeting's notes as it starts, Conductor's setup, Bring In
// From Granola, a helper's report, the terminal host, a linked computer's or a phone message's words,
// a bot's copy, a signed document's versions): read from the code, each writes codes, never the
// error's words. The server's uncaught error keeps Node's own codes (ERR_…, and its cause's).
// scrub, the backstop: paths with quotes, spaces, no-break spaces and commas in their names taken
// out whole, and a line made to be slow (100 KB) read in a moment. The crash server's fingerprint
// tells two crashes in the window's built code apart by their line and column.
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { startKit, checks, until, ROOT, OUT, IS_WIN } from '../lib/harness.mjs'

const { ok, skip, done } = checks('crash-words')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }

// ---------- scrub, the backstop ----------
const { scrub } = await import('../../shared/crashreport.js')
await part('scrub', async () => {
  const H = ['', 'Users', 'zoe'].join('/')
  const o = { home: H, app: '/Applications/Bridge AI.app/Contents/Resources/app', names: [] }
  const cases = [
    [`ENOENT: no such file or directory, open '${H}/Documents/Mom's Ocelot minutes.docx'`, "ENOENT: no such file or directory, open '~/<path>'"],
    [`${H}/Documents/Acme Ocelot Board/minutes.docx couldn't go`, "~/<path> couldn't go"],
    [`/Volumes/My Ocelot Drive/Clients/x.docx couldn't go`, "<path> couldn't go"],
    [`${H}/Documents/Ocelot\u00a0minutes.docx couldn't go`, "~/<path> couldn't go"],
    [`/System/Volumes/Data${H}/Documents/Ocelot Plan.docx couldn't go`, "<path> couldn't go"],
    ['/Volumes/Work/q3/plan.key and /tmp/bridge-xyz/a.wav', '<path> and <path>'],
  ]
  const bad = cases.map(([i, want]) => [i, scrub(i, o), want]).filter(([, got, want]) => got !== want)
  ok(!bad.length, 'scrub: a path whose names have a quote, spaces in a folder\'s name, or a no-break space, and one on the data volume, taken out whole; two paths stay two', bad)
  const slow = ['a.'.repeat(50000), `${'a.'.repeat(50000)}@`, `'~/${'a'.repeat(100000)}`, `!~/x ${Array.from({ length: 5 }, () => `${'a.'.repeat(8000)}aa_`).join(' ')} `]
  const took = slow.map((t) => { const t0 = performance.now(); scrub(t, { ...o, hosts: true }); return Math.round(performance.now() - t0) })
  ok(took.every((ms) => ms < 1000), 'scrub: lines of 100 KB made to be slow (dots, an email\'s, a quote not closed, words after a path) each read in a moment', took)
})

// ---------- the crash server's fingerprint ----------
await part('fingerprint', async () => {
  const { fingerprint } = await import('../../counts/worker.js')
  const at = (l, c) => `Bridge AI: 9.9.9\n\nError: TypeError at <app>/assets/index-Ab12.js:${l}:${c} (code: Bridge AI hit a problem of its own)\n    at <app>/assets/index-Ab12.js:${l}:${c}`
  const [a, b] = [await fingerprint('ui', 'x', at(812, 3301)), await fingerprint('ui', 'x', at(1203, 77))]
  ok(a !== b && a === await fingerprint('ui', 'x', at(812, 3301)), 'the crash server tells two crashes in the window\'s built code apart by where in it (its line and column), and one again is the same', [a, b])
})

// ---------- the server's uncaught error keeps Node's codes ----------
await part('Node\'s codes', async () => {
  const dir = path.join(OUT, 'crash-words-unit')
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
  const crash = (throwIt) => {
    const boom = `import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'server', 'crashes.js')).href)}).then((c) => { c.watch('9.9.9'); setTimeout(() => { ${throwIt} }, 10) })`
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', boom], { env: { PATH: process.env.PATH, HOME: dir, BRIDGE_HOME: dir }, encoding: 'utf8', timeout: 20000 })
    let kept = null
    try { kept = JSON.parse(fs.readFileSync(path.join(dir, 'cache', 'crash.json'), 'utf8')) } catch { /* none */ }
    return { said: `${r.stdout}${r.stderr}`, kept }
  }
  const a = crash('fs.readFileSync(undefined)'.replace('fs.', 'process.getBuiltinModule("fs").'))
  ok(/ERR_INVALID_ARG_TYPE/.test(a.said) && a.kept?.code === 'ERR_INVALID_ARG_TYPE', 'an error of Node\'s own: its log line and the crash kept say its code (ERR_INVALID_ARG_TYPE)', a)
  const b = crash("const e = new TypeError('fetch failed'); e.cause = Object.assign(new Error('connect ECONNREFUSED 10.0.0.5:443'), { code: 'ECONNREFUSED' }); throw e")
  ok(/ECONNREFUSED/.test(b.said) && b.kept?.cause?.code === 'ECONNREFUSED', 'and its cause\'s (fetch failed: ECONNREFUSED)', b)
})

// Words of yours, each its own, so whichever shows says where it came from.
const WORDS = { data: 'Zephyrine', backup: 'Quokka Merger', bot: 'Marmoset Concierge', file: 'Ocelot Wrenfield', crash: 'Tamarind' }
const got = []
const srv = http.createServer((req, res) => {
  let body = ''
  req.on('data', (d) => { body += d })
  req.on('end', () => { got.push(body); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}') })
})
await new Promise((r) => srv.listen(0, '127.0.0.1', r))
let DATA = null
const kit = await startKit('crash-words', {
  config: { name: 'Tester', crashReports: { send: true } },
  env: ({ data }) => {
    // (Moved, as the person did: the kit's settings go with it.)
    DATA = path.join(path.dirname(data), `${WORDS.data} Bridge Data`)
    fs.mkdirSync(DATA, { recursive: true })
    fs.copyFileSync(path.join(data, 'config.json'), path.join(DATA, 'config.json'))
    return { BRIDGE_HOME: DATA, BRIDGE_CRASHES_URL: `http://127.0.0.1:${srv.address().port}/v1/report` }
  },
})
const api = kit.api
const yours = (text) => Object.entries(WORDS).filter(([, w]) => w.split(' ').some((x) => String(text).includes(x))).map(([k]) => k)

try {
  await api('/setup', { name: 'Tester' })
  ok(/data: a folder of its own \(BRIDGE_HOME\)/.test(kit.log()) && !kit.log().includes(WORDS.data), 'the data folder, moved: the log says it\'s a folder of its own, not where', kit.log().split('\n').find((l) => /^Bridge AI on/.test(l)))

  // Back Up to a Folder, to a folder of yours that's gone since.
  const folder = path.join(kit.home, `${WORDS.backup} Backups`)
  fs.mkdirSync(folder, { recursive: true })
  await api('/backup-folder', { folder }, 'PUT')
  fs.rmSync(folder, { recursive: true, force: true })
  const ran = await api('/backup-folder/run', { wait: true }).catch((e) => e)
  const backupLine = () => kit.log().split('\n').find((l) => /^Back Up to a Folder/.test(l)) || ''
  await until(() => backupLine(), 5000, 100)
  ok(/^Back Up to a Folder didn't back up \(gone\b/.test(backupLine()) && !yours(backupLine()).length, 'Back Up to a Folder to a folder that\'s gone: the log says so in codes, not the folder', { line: backupLine(), ran: ran?.last || ran?.message })

  // A bot you named, and one with Bridge AI's own name for a new bot.
  const bot = await api('/bots', { name: WORDS.bot }).catch((e) => ({ error: e.message }))
  const plain = await api('/bots', { name: 'Bridge AI' }).catch((e) => ({ error: e.message }))
  ok(!!bot && !bot.error && !!plain && !plain.error, 'a bot, named by you, and one named Bridge AI', { bot, plain })

  // A file of yours a route couldn't send (it passes the error on, and Express would log all of it).
  if (IS_WIN || process.getuid?.() === 0) skip('a file a route couldn\'t send', 'a file can\'t be made unreadable here')
  else {
    const f = path.join(DATA, 'cache', 'uploads', `${WORDS.file} notes.docx`)
    fs.mkdirSync(path.dirname(f), { recursive: true })
    fs.writeFileSync(f, 'x')
    fs.chmodSync(f, 0)
    const r = await fetch(`${kit.url}/api/upload/raw?path=${encodeURIComponent(f)}`).catch((e) => ({ status: e.message }))
    const line = await until(() => kit.log().split('\n').find((l) => /^Couldn't answer GET \/api\/upload\/raw/.test(l)), 5000, 100)
    ok(r.status === 500 && /\bEACCES\b/.test(line || '') && !yours(kit.log()).length, 'a file of yours a route couldn\'t send: answered as before (500), and the log says so in codes, without its name', { status: r.status, line, yours: yours(kit.log()) })
    fs.chmodSync(f, 0o600)
  }

  // Crashed by an error whose words are yours (JSON.parse quotes what it read), and started again.
  // The server's crash as crashes.js writes it down, and what it printed as the desktop app keeps it
  // in logs/server.log, after the lines before it.
  await kit.restart(() => {
    const boom = `import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'server', 'crashes.js')).href)}).then((c) => { c.watch('9.9.9'); setTimeout(() => { JSON.parse(${JSON.stringify(`${WORDS.crash} and the board's notes`)}) }, 10) })`
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', boom], { env: { PATH: process.env.PATH, HOME: kit.home, BRIDGE_HOME: DATA }, encoding: 'utf8', timeout: 20000 })
    fs.mkdirSync(path.join(DATA, 'logs'), { recursive: true })
    // A line longer than a report keeps of one (400), cut inside a file's path, quoted and not:
    // taken out whole before the cut, or its first words would be left with nothing after them.
    const doc = `${kit.home}/Documents/${WORDS.file} Board/notes 2026.docx`
    const cutIn = (before, after) => `Notes ${'w'.repeat(Math.max(1, 400 - 7 - before.length - doc.indexOf(' Board') - 3))} ${before}${doc}${after}`
    fs.writeFileSync(path.join(DATA, 'logs', 'server.log'), [
      ...kit.log().split('\n').filter(Boolean).slice(-20),
      `Bots: ${WORDS.bot}'s slack tokens couldn't be moved: EACCES`,
      `Back Up & Move couldn't keep what happened: ENOSPC: no space left on device, open '${kit.home}/Documents/${WORDS.file}.docx'`,
      `What's Using Space: ${kit.home}/Documents/${WORDS.file}.docx couldn't go to the Trash`,
      cutIn('open \'', '\' failed'),
      cutIn('What\'s Using Space: ', ' couldn\'t go to the Trash'),
      ...`${r.stdout}${r.stderr}`.split('\n').filter(Boolean),
    ].join('\n') + '\n')
  })
  ok(!!(await until(() => got.length >= 1, 10000, 100)), 'crashed and started again: its report goes by itself', got.length)
  const sent = got[0] ? JSON.parse(got[0]) : {}
  const all = `${sent.title}\n${sent.what || ''}\n${sent.details}`
  ok(/^The server stopped: SyntaxError\b/.test(sent.title || '') && /^Error: SyntaxError\b/m.test(sent.details || ''), 'sent by itself: the error as codes (its kind)', { title: sent.title, details: sent.details })
  ok(!yours(all).length, 'and nothing of yours anywhere in it: not the data folder, the backup folder, the bot, the file or the error\'s words', { yours: yours(all), details: sent.details })
  ok(/<bot>/.test(sent.details) && /'~\/<path>'/.test(sent.details), 'the bot taken out by name, the file as a path', sent.details)
  ok(/^Bridge AI: 9\.9\.9 /m.test(sent.details) && /^Bridge AI on http/m.test(sent.details), 'a bot with Bridge AI\'s own name: Bridge AI\'s words stay as they are', sent.details)

  // The window's errors, sent by themselves: two in Bridge AI's built code at different places, the
  // first with a line in its message made to look like a line of the log, the second with a built
  // file's name in its message and a frame from another site.
  const built = fs.readdirSync(path.join(ROOT, 'dist', 'assets')).filter((f) => /\.js$/.test(f))[0]
  const ui = (message, frames) => api('/ui-error', { where: 'This view', message, stack: `TypeError: ${message}\n${frames.join('\n')}`, url: '/' })
  await ui(`Cannot read properties of undefined (reading 'x')\n2026-12-20T10:00:02.000Z 3.28.3 [${WORDS.file} diagnosis] ${WORDS.crash}`, [`    at Ab (http://127.0.0.1:7420/assets/${built}:12:34)`])
  await until(() => got.length >= 2, 8000, 100)
  await ui(`Couldn't load /assets/${WORDS.backup.replace(' ', '-')}-Layoffs.js:3:4`, [`    at y (https://intranet.example/assets/${WORDS.backup.replace(' ', '-')}-payroll.js:3:4)`, `    at Cd (http://127.0.0.1:7420/assets/${built}:56:78)`])
  ok(!!(await until(() => got.length >= 3, 8000, 100)), 'two errors in the window, in different places: each goes by itself, as its own', got.map((g) => JSON.parse(g).title))
  const [u1, u2] = got.slice(1, 3).map((g) => JSON.parse(g))
  ok(!!u1 && !!u2 && u1.title !== u2.title && u1.title.includes(`<app>/assets/${built}:12:34`) && u2.title.includes(`<app>/assets/${built}:56:78`), 'each said by its kind and where in Bridge AI\'s built code it was', [u1?.title, u2?.title])
  ok(!!u2 && !yours(`${u1.title}\n${u1.details}\n${u2.title}\n${u2.details}`).length && !/intranet|Layoffs|payroll/.test(u2.details), 'nothing of yours in them: not a line made to look like the log\'s, nor a file\'s name in the message, nor another site\'s frame', [u1?.details, u2?.details])

  // Report on GitHub, which you read first: the error as it was, but the log's lines with nothing of yours.
  const shown = await api('/crashes/report', { kind: 'last' })
  const tail = shown.details.slice(shown.details.indexOf('Last lines of server.log:'))
  ok(shown.details.includes('Last lines of server.log:') && !yours(tail.replace(/^Bridge AI: an error nothing caught: .*$/m, '')).length, 'Report on GitHub: the log\'s lines with nothing of yours', tail)

  // The lines no test here makes carry your words, read from the code: each writes codes.
  const src = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8')
  const lines = [
    ['server/meetings.js', /console\.log\(`After the notes of [^\n]*/],
    ['server/meetitems.js', /console\.log\(`Action items from [^\n]*/],
    ['server/index.js', /console\.log\(`Notes for [^\n]*/],
    ['server/index.js', /console\.log\(`Conductor: (?:its setup|\$\{e\.message\})[^\n]*/],
    ['server/granola.js', /console\.log\(`Bring In From Granola stopped[^\n]*/],
    ['server/backupfolder.js', /console\.log\(`Back Up to a Folder(?: didn't back up|: \$\{e\.message\})[^\n]*/],
    ['server/delegate.js', /console\.log\(`Couldn't \$\{h\.list[^\n]*/],
    ['server/runtime/builtin.js', /console\.log\(`Terminal host: (?:it failed|\$\{e\.message\})[^\n]*/],
    ['server/machines.js', /console\.log\(`machines: \$\{m\.name\} can't reach this computer[^\n]*/],
    ['server/inbox.js', /console\.log\(`relay: a message from \$\{device\.name[^\n]*/],
    ['server/frontdesk.js', /console\.log\(`A bot's copy couldn't be put aside[^\n]*/],
    ['server/frontdesk.js', /console\.log\(`A bot's copy couldn't be put back[^\n]*/],
    ['server/signing.js', /console\.error\(`signing: signed, but its versions couldn't say so[^\n]*/],
  ].map(([f, re]) => [f, re.exec(src(f))?.[0] || ''])
  const words = lines.filter(([, l]) => !l || /\.message\b|\$\{r\.(?:error|text)\}|\$\{e\}|\$\{error\}/.test(l) || !/failures\.codesLine\(/.test(l))
  ok(!words.length, 'the log lines that write an error write its codes, never its words', words)
  // (This suite runs when what it reads changes.)
  const entry = /\{ name: 'crash-words'[^\n]*/.exec(src('test/run.mjs'))?.[0] || ''
  ok(['index', 'bots', 'machines', 'inbox', 'frontdesk', 'signing'].every((f) => entry.includes(f)), 'crash-words runs when index.js, bots.js and the rest it reads change', entry)
} finally {
  kit.stop()
  srv.close()
}
process.exitCode = done().fail ? 1 : 0
