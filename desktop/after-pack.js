// After the Mac app is put together and before it's signed: the Helper, which the server runs on
// (main.js), gets the app's reasons for asking for your calendars, the mic and a call's sound. macOS
// takes the reason from the app a question comes from and turns one down without asking when that
// app gives none, so this keeps a question from the server's helpers (bridgecal, calltap) answerable
// whichever of the two macOS counts it as.
// The other chip's packages go too (stage.js put both chips' in for the two Mac apps: sherpa-onnx,
// ccusage), so each app carries only the binaries it runs: any package that says it's for macOS on
// one chip, and not this app's; and the other chip's llama-server (native/llama/darwin-<arch>).
// And Bridge AI Screen (build/helpers, from stage.js) goes in Contents/Helpers, an app of its own
// (screenApp): the app's version, its icon, and the app's bundle id with .screen after it, which is
// what its own check of who started it, and macOS's list of what may record the screen, go by.
// And the app's main executable is Bridge AI's own, not Electron's (launcher.js): one that can't be run
// as Node.js by another program. Electron's fuses are set after this, and the whole app signed.
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const launcher = require('./launcher.js')

function otherChips(dir, arch) {
  if (!fs.existsSync(dir)) return
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory() || e.name.startsWith('.')) continue
    const p = path.join(dir, e.name)
    if (e.name.startsWith('@')) { otherChips(p, arch); continue }
    let pkg = null
    try { pkg = JSON.parse(fs.readFileSync(path.join(p, 'package.json'), 'utf8')) } catch { /* not a package */ }
    if (pkg?.os?.includes('darwin') && pkg.cpu?.length && !pkg.cpu.includes(arch)) { fs.rmSync(p, { recursive: true, force: true }); continue }
    otherChips(path.join(p, 'node_modules'), arch)
  }
}

// The copy packed is the one listed (rootlist.js: app-root.list, which the app checks it against
// every time it starts a server): anything else and the build stops here, before it's signed.
async function asListed(root, arch) {
  const r = await require('./rootlist.js').verify(root, fs.readFileSync(path.join(__dirname, 'app-root.list'), 'utf8'), { arch })
  if (!r.ok) throw new Error(`The app's copy of Bridge AI isn't the one app-root.list lists (run desktop/stage.js again): ${JSON.stringify({ changed: r.changed.slice(0, 5), added: r.added.slice(0, 5), missing: r.missing.slice(0, 5) })}`)
}

// Bridge AI Screen.app into the Mac app (app: its path), as built by stage.js (from: build/helpers);
// its Info.plist made the app's: id (the app's + .screen), version and icon. Returns where it went,
// or null when there's none to put in (a Mac without Xcode's tools: said).
function screenApp(app, { id, version, from = path.join(__dirname, 'build', 'helpers', 'Bridge AI Screen.app'), plutil = (args) => execFileSync('plutil', args) } = {}) {
  const to = path.join(app, 'Contents', 'Helpers', 'Bridge AI Screen.app')
  fs.rmSync(to, { recursive: true, force: true })
  if (!fs.existsSync(path.join(from, 'Contents', 'MacOS', 'Bridge AI Screen'))) {
    console.warn('  • no Bridge AI Screen.app to put in: seeing the screen and pressing keys will be off in this build')
    return null
  }
  fs.mkdirSync(path.dirname(to), { recursive: true })
  fs.cpSync(from, to, { recursive: true, verbatimSymlinks: true })
  // (A signature from its build here is no use: the app's signing signs it again, sign.js.)
  fs.rmSync(path.join(to, 'Contents', '_CodeSignature'), { recursive: true, force: true })
  const plist = path.join(to, 'Contents', 'Info.plist')
  if (id) plutil(['-replace', 'CFBundleIdentifier', '-string', `${id}.screen`, plist])
  if (version) { plutil(['-replace', 'CFBundleShortVersionString', '-string', String(version), plist]); plutil(['-replace', 'CFBundleVersion', '-string', String(version), plist]) }
  const icon = path.join(app, 'Contents', 'Resources', 'icon.icns')
  if (fs.existsSync(icon)) {
    fs.mkdirSync(path.join(to, 'Contents', 'Resources'), { recursive: true })
    fs.copyFileSync(icon, path.join(to, 'Contents', 'Resources', 'icon.icns'))
    plutil(['-replace', 'CFBundleIconFile', '-string', 'icon.icns', plist])
  }
  return to
}

exports.default = async (ctx) => {
  const name = ctx.packager.appInfo.productFilename
  const arch = require('electron-builder').Arch[ctx.arch]
  if (ctx.electronPlatformName !== 'darwin') return asListed(path.join(ctx.appOutDir, 'resources', 'app-root'), arch)
  // (The app's bundle id as its own Info.plist has it now: a build with an id of its own too.)
  const mainPlist = path.join(ctx.appOutDir, `${name}.app`, 'Contents', 'Info.plist')
  const id = execFileSync('plutil', ['-extract', 'CFBundleIdentifier', 'raw', '-o', '-', mainPlist], { encoding: 'utf8' }).trim()
  launcher.put(path.join(ctx.appOutDir, `${name}.app`), arch)
  screenApp(path.join(ctx.appOutDir, `${name}.app`), { id, version: ctx.packager.appInfo.version })
  otherChips(path.join(ctx.appOutDir, `${name}.app`, 'Contents', 'Resources', 'app-root', 'node_modules'), arch)
  for (const other of ['arm64', 'x64'].filter((a) => a !== arch)) fs.rmSync(path.join(ctx.appOutDir, `${name}.app`, 'Contents', 'Resources', 'app-root', 'native', 'llama', `darwin-${other}`), { recursive: true, force: true })
  const plist = path.join(ctx.appOutDir, `${name}.app`, 'Contents', 'Frameworks', `${name} Helper.app`, 'Contents', 'Info.plist')
  const reasons = Object.entries(ctx.packager.config.mac?.extendInfo || {}).filter(([k]) => /UsageDescription$/.test(k))
  for (const [k, v] of reasons) execFileSync('plutil', ['-replace', k, '-string', String(v), plist])
  await asListed(path.join(ctx.appOutDir, `${name}.app`, 'Contents', 'Resources', 'app-root'), arch)
}
exports.screenApp = screenApp
