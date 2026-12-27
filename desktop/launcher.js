// The Mac app's main executable: Bridge AI's own (native/bridgelauncher.c, which says why), built for
// the app being packaged and put in place of Electron's (after-pack.js), and the packaged app checked
// once it's signed (notarize-app.js): a build whose main executable could run as Node.js, or whose
// fuses, identifiers or signature aren't as they should be, fails there and is never released.
// Only for packaging: none of this is in the app.
const { execFileSync, spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const SOURCE = path.join(__dirname, '..', 'native', 'bridgelauncher.c')
const CLANG_ARCH = { arm64: 'arm64', x64: 'x86_64' }
const FRAMEWORK = 'Electron Framework'
const tool = (cmd, args) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  if (r.error || r.status !== 0) throw new Error(`${path.basename(cmd)} ${r.error ? `didn't run (${r.error.message})` : `failed: ${(r.stderr || r.stdout || '').trim()}`}`)
  return r.stdout
}
const infoOf = (app, key) => execFileSync('plutil', ['-extract', key, 'raw', '-o', '-', path.join(app, 'Contents', 'Info.plist')], { encoding: 'utf8' }).trim()
const mainOf = (app) => path.join(app, 'Contents', 'MacOS', infoOf(app, 'CFBundleExecutable'))
const helperOf = (app) => path.join(app, 'Contents', 'Frameworks', `${path.basename(mainOf(app))} Helper.app`)

// Everything an executable takes from elsewhere, Electron's framework and the system alike, sorted.
// (Without the $INODE64 an Intel one's names can end in; a line of nm's that isn't as expected is kept
// whole, so it's never missed.)
const taken = (file) => tool('nm', ['-um', file]).split('\n').map((l) => l.trim()).filter(Boolean).map((l) => (/^\(undefined\) (?:weak )?external (\S+) \(from [^)]+\)$/.exec(l)?.[1] || l).replace(/\$[A-Z0-9_]+$/, '')).sort()
// ...Electron's own main executable (44.9.3 and 45.4.1, the Apple silicon ones): all of it, so one that
// does anything more, or less, is seen.
const ELECTRONS = ['_ElectronInitializeICUandStartNode', '_ElectronMain', '__ZN8electron5fuses18IsRunAsNodeEnabledEv', '___error', '___stderrp', '___stdinp', '___stdoutp', '_freopen', '_fstat', '_getenv', 'dyld_stub_binder']
// ...and all Bridge AI's may: what native/bridgelauncher.c calls, and what a compiler puts in for it.
// Nothing that looks up a name or loads a library as it runs (dlsym, dlopen).
const MAIN = '_ElectronMain'
const OURS = [MAIN, '__NSGetEnviron', '__NSGetExecutablePath', '___error', '___stderrp', '___stdinp', '___stdoutp', '_execve', '_fprintf', '_freopen', '_fstat', '_fwrite', '_strlen', '_strncmp',
  '___bzero', '___chkstk_darwin', '____chkstk_darwin', '___stack_chk_fail', '___stack_chk_guard', '_bcmp', '_memcmp', '_memcpy', '_memset', 'dyld_stub_binder']
const notOurs = (file) => { const has = taken(file); return [...has.filter((n) => !OURS.includes(n)), ...(has.includes(MAIN) ? [] : [`no ${MAIN}`])] }
// The oldest macOS it's for and the SDK it was made with: macOS goes by the main executable's for how
// the app looks and behaves, so Bridge AI's says what Electron's does.
function versionOf(file) {
  const m = /cmd LC_BUILD_VERSION[\s\S]*?minos (\S+)[\s\S]*?sdk (\S+)/.exec(tool('otool', ['-l', file]))
  if (!m) throw new Error(`${path.basename(file)} doesn't say which macOS it's for`)
  return { min: m[1], sdk: m[2] }
}

// Builds it for the packaged app (its path) and puts it in place of Electron's. Throws when it can't,
// or when Electron's own does something this one doesn't know of (electrons: what it's known to take).
function put(app, arch, { source = SOURCE, electrons = ELECTRONS } = {}) {
  const main = mainOf(app)
  const has = taken(main)
  const news = [...has.filter((n) => !electrons.includes(n)).map((n) => `it takes ${n} too`), ...electrons.filter((n) => !has.includes(n)).map((n) => `it doesn't take ${n}`)]
  if (news.length) throw new Error(`Electron's own main executable isn't the one native/bridgelauncher.c stands in for (${news.join(', ')}): bring that file up to date with Electron's shell/app/electron_main_mac.cc, then ELECTRONS in desktop/launcher.js`)
  const { min, sdk } = versionOf(main)
  const cpu = CLANG_ARCH[arch]
  if (!cpu) throw new Error(`no Mac has a ${arch} chip`)
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-launcher-'))
  try {
    const obj = path.join(tmp, 'main.o')
    const out = path.join(tmp, 'main')
    try {
      tool('xcrun', ['--sdk', 'macosx', 'clang', '-target', `${cpu}-apple-macos${min}`, '-Os', '-Wall', '-Wextra', '-Werror', '-fstack-protector-strong', '-c', source, '-o', obj])
      tool('xcrun', ['--sdk', 'macosx', 'ld', '-arch', cpu, '-platform_version', 'macos', min, sdk, '-syslibroot', tool('xcrun', ['--sdk', 'macosx', '--show-sdk-path']).trim(), '-F', path.join(app, 'Contents', 'Frameworks'), '-framework', FRAMEWORK, '-lSystem', '-rpath', '@executable_path/../Frameworks', '-dead_strip', '-o', out, obj])
    } catch (e) { throw new Error(`The app's main executable (native/bridgelauncher.c) didn't build, which needs Xcode's command line tools (xcode-select --install): ${e.message}`) }
    if (notOurs(out).length) throw new Error(`the app's main executable takes more than it should (${notOurs(out).join(', ')}): OURS in desktop/launcher.js says what it may`)
    fs.copyFileSync(out, main)
    fs.chmodSync(main, 0o755)
  } finally { fs.rmSync(tmp, { recursive: true, force: true }) }
  return main
}

// Electron's fuses as they must be in the packaged app, by their names in desktop/package.json, and
// their places on the wire (@electron/fuses' FuseV1Options). RunAsNode is the Helper's: the main
// executable has no way to use it (native/bridgelauncher.c).
const FUSES = { runAsNode: [0, true], enableNodeOptionsEnvironmentVariable: [2, false], enableNodeCliInspectArguments: [3, false], enableEmbeddedAsarIntegrityValidation: [4, true], onlyLoadAppFromAsar: [5, true] }
const SENTINEL = 'dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX'
function fusesOf(app) {
  const bytes = fs.readFileSync(path.join(app, 'Contents', 'Frameworks', `${FRAMEWORK}.framework`, FRAMEWORK))
  const at = bytes.indexOf(SENTINEL)
  if (at < 0 || bytes.indexOf(SENTINEL, at + 1) >= 0) throw new Error('Electron\'s fuses weren\'t found in its framework')
  const n = bytes[at + SENTINEL.length + 1]
  return bytes.subarray(at + SENTINEL.length + 2, at + SENTINEL.length + 2 + n).toString('latin1')
}
// What an entitlement of the app's would let another program do in it: none of the app's own may have
// one. (disable-library-validation is only for a build signed with Bridge AI's own certificate:
// entitlements.own.mac.plist.)
const NEVER = ['com.apple.security.get-task-allow', 'com.apple.security.cs.allow-dyld-environment-variables', 'com.apple.security.cs.disable-executable-page-protection', 'com.apple.security.cs.allow-unsigned-executable-memory']
const LIBRARIES = 'com.apple.security.cs.disable-library-validation'
const signatureOf = (file) => { const r = spawnSync('codesign', ['-d', '-vv', '--entitlements', '-', '--xml', file], { encoding: 'utf8' }); return { said: r.stderr || '', entitlements: r.stdout || '' } }

// What's wrong with the packaged, signed app (its path): a line each, none when it's as it should be.
function wrongs(app) {
  const out = []
  const check = (fn) => { try { const w = fn(); if (w) out.push(w) } catch (e) { out.push(e.message) } }
  check(() => { const more = notOurs(mainOf(app)); return more.length ? `its main executable isn't Bridge AI's own (native/bridgelauncher.c): ${more.join(', ')}` : null })
  check(() => { const wire = fusesOf(app); const bad = Object.entries(FUSES).filter(([, [i, on]]) => wire[i] !== (on ? '1' : '0')).map(([k, [, on]]) => `${k} isn't ${on ? 'on' : 'off'}`); return bad.length ? `Electron's fuses: ${bad.join(', ')}` : null })
  check(() => { tool('codesign', ['--verify', '--deep', '--strict', app]); return null })
  const main = signatureOf(app)
  let id = null // the app's bundle id, which its signature must say too
  check(() => { id = infoOf(app, 'CFBundleIdentifier'); return null })
  const adHoc = /^Signature=adhoc$/m.test(main.said)
  const team = /^TeamIdentifier=([A-Z0-9]{10})$/m.exec(main.said)?.[1] || null
  for (const [what, file, want] of [['the app', app, id], ['its Helper', helperOf(app), id && `${id}.helper`]]) {
    const s = signatureOf(file)
    const its = /^Identifier=(\S+)$/m.exec(s.said)?.[1]
    if (!its || its !== want) out.push(`${what} is signed as ${its || 'nothing'}, not ${want || 'an app of its own'}`)
    if (!adHoc && !/flags=0x[0-9a-f]*\(.*runtime.*\)/.test(s.said)) out.push(`${what} isn't signed with the hardened runtime`)
    const more = [...NEVER, ...(team ? [LIBRARIES] : [])].filter((k) => s.entitlements.includes(`<key>${k}</key>`))
    if (more.length) out.push(`${what} is signed with what lets other code into it: ${more.join(', ')}`)
  }
  return out
}
function check(app) {
  const bad = wrongs(app)
  if (bad.length) throw new Error(`${path.basename(app)} isn't safe to release:\n${bad.map((b) => `  - ${b}`).join('\n')}`)
}

module.exports = { put, check, wrongs, taken, fusesOf, FUSES, ELECTRONS }
