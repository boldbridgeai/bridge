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
// And the log lines that write an error which a test can't make carry your words (the summary's
// after-steps, action items handed on, a meeting's notes as it starts, Conductor's setup, Bring In
// From Granola, a helper's report): read from the code, each writes codes, never the error's words.
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { startKit, checks, until, ROOT } from '../lib/harness.mjs'

const { ok, done } = checks('crash-words')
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

  // A bot you named.
  const bot = await api('/bots', { name: WORDS.bot }).catch((e) => ({ error: e.message }))
  ok(!!bot && !bot.error, 'a bot, named by you', bot)

  // Crashed by an error whose words are yours (JSON.parse quotes what it read), and started again.
  // The server's crash as crashes.js writes it down, and what it printed as the desktop app keeps it
  // in logs/server.log, after the lines before it.
  await kit.restart(() => {
    const boom = `import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'server', 'crashes.js')).href)}).then((c) => { c.watch('9.9.9'); setTimeout(() => { JSON.parse(${JSON.stringify(`${WORDS.crash} and the board's notes`)}) }, 10) })`
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', boom], { env: { PATH: process.env.PATH, HOME: kit.home, BRIDGE_HOME: DATA }, encoding: 'utf8', timeout: 20000 })
    fs.mkdirSync(path.join(DATA, 'logs'), { recursive: true })
    fs.writeFileSync(path.join(DATA, 'logs', 'server.log'), [
      ...kit.log().split('\n').filter(Boolean).slice(-20),
      `Bots: ${WORDS.bot}'s slack tokens couldn't be moved: EACCES`,
      `Back Up & Move couldn't keep what happened: ENOSPC: no space left on device, open '${kit.home}/Documents/${WORDS.file}.docx'`,
      `What's Using Space: ${kit.home}/Documents/${WORDS.file}.docx couldn't go to the Trash`,
      ...`${r.stdout}${r.stderr}`.split('\n').filter(Boolean),
    ].join('\n') + '\n')
  })
  ok(!!(await until(() => got.length >= 1, 10000, 100)), 'crashed and started again: its report goes by itself', got.length)
  const sent = got[0] ? JSON.parse(got[0]) : {}
  const all = `${sent.title}\n${sent.what || ''}\n${sent.details}`
  ok(/^The server stopped: SyntaxError\b/.test(sent.title || '') && /^Error: SyntaxError\b/m.test(sent.details || ''), 'sent by itself: the error as codes (its kind)', { title: sent.title, details: sent.details })
  ok(!yours(all).length, 'and nothing of yours anywhere in it: not the data folder, the backup folder, the bot, the file or the error\'s words', { yours: yours(all), details: sent.details })
  ok(/<bot>/.test(sent.details) && /'~\/<path>'/.test(sent.details), 'the bot taken out by name, the file as a path', sent.details)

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
  ].map(([f, re]) => [f, re.exec(src(f))?.[0] || ''])
  const words = lines.filter(([, l]) => !l || /\.message\b|\$\{r\.error\}|\$\{e\}/.test(l) || !/failures\.codesLine\(/.test(l))
  ok(!words.length, 'the log lines that write an error write its codes, never its words', words)
} finally {
  kit.stop()
  srv.close()
}
process.exitCode = done().fail ? 1 : 0
