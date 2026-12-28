// Stand-in for native/bridgekeys (the dictation key and pasting on a Mac), so the desktop app's side
// (desktop/dictation.js) can be checked on any computer without a key pressed, a key sent or the
// clipboard touched:
//   hotkey <code> <mods>   the key set at once; with $BRIDGEKEYS_PRESS, pressed in TextEdit (pid 4242)
//                          a moment later and let go after ($BRIDGEKEYS_HOLD ms later, else 550);
//                          "press" and "release" on stdin too. $BRIDGEKEYS_TAKEN: the key codes
//                          (comma-separated) another app has: {"error":"taken"}; $BRIDGEKEYS_PIDS: a
//                          file its process id is noted in, for a test to end it
//   modifier fn|ralt       one key on its own: set at once, unless $BRIDGEKEYS_LISTEN is "no" (macOS
//                          not letting it listen: {"error":"input-monitoring"}); "press", "release"
//                          and "other" (another key while it's held) on stdin
//   listen-access, listen-ask   whether it may listen ($BRIDGEKEYS_LISTEN); listen-ask is noted in
//                          $BRIDGEKEYS_LOG
//   selection [--pid <pid>]  the text selected there: $BRIDGEKEYS_SELECTION ("" when unset), noted in
//                          $BRIDGEKEYS_LOG
//   front                  TextEdit in front (pid 4242), or what $BRIDGEKEYS_FRONT says (JSON)
//   context [--pid <pid>] [--no-copy]  what's open and selected there (Ask From Any App):
//                          $BRIDGEKEYS_CONTEXT (JSON, laid over TextEdit's), noted in $BRIDGEKEYS_LOG;
//                          Messages in front: {"never":true}
//   paste [--pid <pid>]    what it was given (its arguments and the text on stdin) noted in
//                          $BRIDGEKEYS_LOG, nothing pressed; it answers with $BRIDGEKEYS_PASTE, or
//                          as a paste the app in front read
const fs = require('node:fs')
const [cmd, ...rest] = process.argv.slice(2)
const say = (o) => process.stdout.write(`${JSON.stringify(o)}\n`)
const FRONT = { app: 'TextEdit', bundle: 'com.apple.TextEdit', path: '/System/Applications/TextEdit.app', pid: 4242, secure: false, ...(process.env.BRIDGEKEYS_FRONT ? JSON.parse(process.env.BRIDGEKEYS_FRONT) : {}) }
const down = () => say({ down: Date.now(), ...FRONT })
const up = () => say({ up: Date.now() })
const listen = () => process.env.BRIDGEKEYS_LISTEN !== 'no'
if (cmd === 'listen-access' || cmd === 'listen-ask') {
  if (cmd === 'listen-ask' && process.env.BRIDGEKEYS_LOG) fs.appendFileSync(process.env.BRIDGEKEYS_LOG, `${JSON.stringify({ args: [cmd] })}\n`)
  say({ allowed: listen() })
} else if (cmd === 'modifier' && !listen()) {
  say({ error: 'input-monitoring' })
  process.exit(1)
} else if (cmd === 'hotkey' && (process.env.BRIDGEKEYS_TAKEN || '').split(',').includes(rest[0])) {
  say({ error: 'taken' })
  process.exit(1)
} else if (cmd === 'hotkey' || cmd === 'modifier') {
  say({ ready: true })
  if (process.env.BRIDGEKEYS_PIDS) fs.appendFileSync(process.env.BRIDGEKEYS_PIDS, `${process.pid}\n`)
  if (process.env.BRIDGEKEYS_PRESS) { setTimeout(down, 150); setTimeout(up, 150 + (Number(process.env.BRIDGEKEYS_HOLD) || 550)) }
  let buf = ''
  process.stdin.on('data', (d) => {
    buf += d
    for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
      const line = buf.slice(0, i).trim()
      buf = buf.slice(i + 1)
      if (line === 'press') down()
      else if (line === 'release') up()
      else if (line === 'other') say({ cancel: Date.now() })
    }
  })
  process.stdin.on('end', () => process.exit(0))
} else if (cmd === 'selection') {
  if (process.env.BRIDGEKEYS_LOG) fs.appendFileSync(process.env.BRIDGEKEYS_LOG, `${JSON.stringify({ args: [cmd, ...rest] })}\n`)
  say({ text: process.env.BRIDGEKEYS_SELECTION || '', via: 'ax' })
} else if (cmd === 'front') {
  say(FRONT)
} else if (cmd === 'context') {
  if (process.env.BRIDGEKEYS_LOG) fs.appendFileSync(process.env.BRIDGEKEYS_LOG, `${JSON.stringify({ args: [cmd, ...rest] })}\n`)
  const who = { app: FRONT.app, bundle: FRONT.bundle, pid: FRONT.pid }
  if (FRONT.bundle === 'com.apple.MobileSMS') say({ ...who, never: true })
  else say({ ...who, window: 65711, title: 'Notes.txt', document: '/Users/jane/Notes.txt', url: null, text: 'the selected words', via: 'ax', secure: false, ...(process.env.BRIDGEKEYS_CONTEXT ? JSON.parse(process.env.BRIDGEKEYS_CONTEXT) : {}) })
} else if (cmd === 'paste') {
  let text = ''
  process.stdin.on('data', (d) => { text += d })
  process.stdin.on('end', () => {
    if (process.env.BRIDGEKEYS_LOG) fs.appendFileSync(process.env.BRIDGEKEYS_LOG, `${JSON.stringify({ args: rest, text })}\n`)
    process.stdout.write(`${process.env.BRIDGEKEYS_PASTE || JSON.stringify({ pasted: true, read: true, restored: true })}\n`)
  })
} else process.exit(2)
