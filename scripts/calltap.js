#!/usr/bin/env node
// Builds the meeting helpers into native/bin, or the folder given, each one file for Apple silicon
// and Intel Macs: calltap (the call's sound, native/calltap.swift), callwatch (which apps are on
// a call, native/callwatch.swift), bridgeocr (the text on a captured screen or in a PDF linked to
// a meeting, native/bridgeocr.swift), bridgespeech (speech to text on the Mac itself, with Apple's
// transcriber, native/bridgespeech.swift), bridgecal (asks macOS for your calendars,
// native/bridgecal.swift), bridgereminders (your own to-dos in a Reminders list you pick, the one
// thing Bridge AI writes outside itself, native/bridgereminders.swift), bridgekeys (the dictation key held down in any app, and pasting what you said there,
// native/bridgekeys.swift) and bridgesign (Studio's signing: the trackpad as a pad, Touch ID or the
// Mac's password before signing, and the Keychain's key for your saved signatures,
// native/bridgesign.swift), and bridgetools (Bridge AI's tools that read a page or see a picture: Make
// Searchable, Black Out Text, Extract Text, Remove Background, Blur Faces, native/bridgetools.swift),
// bridgeclip (Pass It's clipboard, read and written only when Bridge AI asks, never past a password
// manager's marks, native/bridgeclip.swift),
// bridgecapture (the screen for Remote Screen and Preview, @screen and Watch a screen on macOS 14,
// native/bridgecapture.swift) and Bridge AI Screen.app (native/bridgescreen.swift with
// native/bridgescreen.plist: the app of its own that holds Screen Recording, Accessibility and Input
// Monitoring, and runs bridgekeys, callwatch's looks at windows and bridgecapture, so agents, which
// Bridge AI starts, never have those). Those three go inside its app too (Contents/MacOS), under its
// seal, each signed with its name as its identifier: the helper runs them only from there.
// Needs Xcode's command line tools (xcode-select --install). Elsewhere, or
// without them, meetings record your mic only, don't notice calls, and use what's on a screen or in
// a PDF as pictures and links only, the dictation key from other apps is tapped, not held, and
// Studio's signing has no Trackpad or Touch ID (its PIN instead) and keeps its key in a file, a
// meeting's to-dos stay on its page and with Chief of Staff (nothing offers Reminders), and the tools that need a Mac's Vision aren't offered. bridgespeech needs the macOS 26 SDK (Xcode 26) to build; with an
// older one it's left out and meetings use whisper.cpp or a service.
//   node scripts/calltap.js [out-dir] [--only name] [--release]
// --release (desktop/stage.js, for the app): bridgesign gives its key and asks for Touch ID only for
// a program signed with its own certificate (Bridge AI), Bridge AI Screen answers only the Bridge AI
// app that started it, and bridgekeys pastes and reads what's selected only for Bridge AI (or Bridge
// AI Screen, inside which it runs), with no test mode. Without it (a build of your own from a clone),
// they're built with BRIDGESIGN_ANY_PARENT, BRIDGESCREEN_ANY_PARENT, BRIDGEKEYS_ANY_PARENT and
// BRIDGEKEYS_TEST, so the server, app and tests run from the clone can use them. Bridge AI Screen.app
// is signed ad hoc here, with the hardened runtime, as an app (the Mac app's build signs it again,
// with its certificate: desktop/sign.js).
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null
// Bridge AI Screen's own tools, built with it (--only bridgescreen builds them too) and put inside it.
const SCREEN_TOOLS = ['bridgekeys', 'callwatch', 'bridgecapture']
const out = path.resolve(process.argv.slice(2).find((a, i, all) => !a.startsWith('--') && all[i - 1] !== '--only') || path.join(ROOT, 'native', 'bin'))
const strict = process.argv.includes('--strict')
const release = process.argv.includes('--release')
if (process.platform !== 'darwin') { console.log('calltap: macOS only, skipped'); process.exit(0) }
fs.mkdirSync(out, { recursive: true })
let failed = false
// [name, oldest macOS it runs on, extra swiftc flags, optional (its build failing isn't a failure)]
const TOOLS = [['calltap', '14.2'], ['callwatch', '14.0'], ['bridgeocr', '14.0'], ['bridgespeech', '14.0', ['-parse-as-library'], true], ['bridgecal', '14.0'], ['bridgereminders', '14.0'], ['bridgekeys', '14.0', release ? [] : ['-D', 'BRIDGEKEYS_TEST', '-D', 'BRIDGEKEYS_ANY_PARENT']], ['bridgetools', '14.0'], ['bridgeclip', '14.0'], ['bridgecapture', '14.0'], ['bridgesign', '14.0', ['-Xlinker', '-sectcreate', '-Xlinker', '__TEXT', '-Xlinker', '__info_plist', '-Xlinker', path.join(ROOT, 'native', 'bridgesign.plist'), ...(release ? [] : ['-D', 'BRIDGESIGN_ANY_PARENT'])]], ['bridgescreen', '14.0', release ? [] : ['-D', 'BRIDGESCREEN_ANY_PARENT']]]
// Bridge AI Screen's app, around the bridgescreen just built (its Info.plist, native/bridgescreen.plist).
const SCREEN_APP = 'Bridge AI Screen.app'
function screenApp(bin) {
  const app = path.join(out, SCREEN_APP)
  fs.rmSync(app, { recursive: true, force: true })
  fs.mkdirSync(path.join(app, 'Contents', 'MacOS'), { recursive: true })
  fs.copyFileSync(path.join(ROOT, 'native', 'bridgescreen.plist'), path.join(app, 'Contents', 'Info.plist'))
  fs.renameSync(bin, path.join(app, 'Contents', 'MacOS', 'Bridge AI Screen'))
  for (const t of SCREEN_TOOLS) {
    const from = path.join(out, t)
    if (!fs.existsSync(from)) { console.warn(`${SCREEN_APP}: no ${t} to put in it`); continue }
    const to = path.join(app, 'Contents', 'MacOS', t)
    fs.copyFileSync(from, to)
    fs.chmodSync(to, 0o755)
    if (spawnSync('codesign', ['--force', '--sign', '-', '--options', 'runtime', '--identifier', t, to], { stdio: 'inherit' }).status !== 0) { console.warn(`${t}: couldn't sign it ad hoc`); failed = true }
  }
  const r = spawnSync('codesign', ['--force', '--sign', '-', '--options', 'runtime', app], { stdio: 'inherit' })
  if (r.status !== 0) { console.warn(`${SCREEN_APP}: couldn't sign it ad hoc`); failed = true } else console.log(`bridgescreen: built ${app}`)
}
for (const [name, macos, flags = [], optional = false] of TOOLS.filter(([n]) => !only || n === only || (only === 'bridgescreen' && SCREEN_TOOLS.includes(n)))) {
  const src = path.join(ROOT, 'native', `${name}.swift`)
  const parts = []
  for (const arch of ['arm64', 'x86_64']) {
    const file = path.join(out, `${name}-${arch}`)
    const r = spawnSync('swiftc', ['-O', ...flags, '-target', `${arch}-apple-macos${macos}`, src, '-o', file], { stdio: optional ? ['ignore', 'inherit', 'pipe'] : 'inherit' })
    if (r.status !== 0) { console.warn(`${name}: couldn't build for ${arch}${optional ? ' (needs the macOS 26 SDK; left out)' : ''}`); if (!optional) failed = true; break }
    parts.push(file)
  }
  if (parts.length === 2) {
    const r = spawnSync('lipo', ['-create', '-output', path.join(out, name), ...parts], { stdio: 'inherit' })
    if (r.status !== 0) { console.warn(`${name}: lipo failed`); failed = true } else if (name === 'bridgescreen') screenApp(path.join(out, name)); else console.log(`${name}: built ${path.join(out, name)}`)
  }
  for (const p of parts) fs.rmSync(p, { force: true })
}
if (failed) { console.warn('calltap: meetings will record your mic only, or not notice calls'); process.exit(strict ? 1 : 0) }
