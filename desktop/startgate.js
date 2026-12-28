// The built app starts only as it was built (main.js, before anything else). It's given no switches
// of its own (a restart, Open at Login and a second copy pass none), so any argument that is one
// (starting with -, or / on Windows) means something else started it to change how it runs: through
// another program's proxy, with what it sends written to a file, with names resolved elsewhere,
// with its windows open to DevTools, with Chromium's stand-in for the keychain (a key everyone
// knows), Node's inspector, another profile. It doesn't start at all, before any window, profile or
// key, and says why in the data folder's logs/desktop.log and on stderr. Only what macOS adds itself
// is let through (-psn_…, -NS…, -Apple…). The same for the environment: Chromium's and Electron's
// logging (ELECTRON_ENABLE_LOGGING, ELECTRON_LOG_FILE), Node's proxy (NODE_USE_ENV_PROXY), on Linux a
// proxy Chromium takes from it (http_proxy, https_proxy, all_proxy, no_proxy, either case), and every
// BRIDGE_ setting but four: BRIDGE_HOME (a data folder of its own, so a second copy runs beside your
// usual one, with a profile, keys and server of its own, nothing of yours), BRIDGE_PORT (the port
// that copy's server is at, which it proves itself at like any), BRIDGE_TELEMETRY (a "no" to usage
// stats and crash reports, which can only turn them off) and BRIDGE_NET_CA_CERTS (NODE_EXTRA_CA_CERTS,
// your network's certificates, as the Mac app's main executable passes it on: cacerts.js). The rest (another copy of the code,
// development mode, the tests' stand-ins and dry runs, other helpers) are for a copy run from source.
// The installers' own settings (install.sh, install.ps1: which version, which folder, don't open it,
// a local archive or mirror) and the bundled server's own internal lockdown/pipe settings (which an
// older server passed to the installer or to `open` before this release) are neither: macOS's open
// and Windows' Start-Process pass on what they were given, and refusing them left an updated app
// closed until someone opened it. Nothing in the app's main process reads them; they're taken out of
// its environment before anything else, so nothing it starts sees them either.
// A Mac build made for the smoke test (scripts/smokewindows.js drives the app through DevTools, with
// the stand-in keychain) is let start with switches: it's the one with its own bundle id
// (dev.bridge-ai.smoke), which its signature covers and which no release has. From source nothing is
// refused.
const fs = require('node:fs')
const path = require('node:path')

const SMOKE_ID = 'dev.bridge-ai.smoke'
const OS_ADDED = { darwin: [/^-psn_/, /^-NS[A-Za-z]/, /^-Apple[A-Za-z]/] }
const ENV = ['ELECTRON_ENABLE_LOGGING', 'ELECTRON_LOG_FILE', 'NODE_USE_ENV_PROXY']
const BRIDGE_OK = ['BRIDGE_HOME', 'BRIDGE_PORT', 'BRIDGE_TELEMETRY', 'BRIDGE_NET_CA_CERTS']
// The installers' own (install.sh, install.ps1), which an update's reopen carries: dropped, not refused.
const INSTALLER = ['BRIDGE_VERSION', 'BRIDGE_APP_DIR', 'BRIDGE_NO_OPEN', 'BRIDGE_ZIP', 'BRIDGE_FILE', 'BRIDGE_EXE', 'BRIDGE_MACOS', 'BRIDGE_RELEASES']
// The bundled server's own lockdown and pipe settings, never read by the app's main process (main.js
// computes its own and clears them): dropped if an older server leaked them into an update's reopen.
const SERVER_OWN = ['BRIDGE_ROOT_LIST', 'BRIDGE_ROOT_LIST_SHA256', 'BRIDGE_CODE_REQ', 'BRIDGE_ROOT_FD', 'BRIDGE_WINDOW_FD', 'BRIDGE_SCREEN_FD']
const DROP = [...INSTALLER, ...SERVER_OWN]
const LINUX_PROXY = ['http_proxy', 'https_proxy', 'all_proxy', 'no_proxy']

// An argument as Chromium reads it (base/command_line.cc): without the whitespace around it, ASCII's,
// and on Windows Unicode's too (JavaScript's \s, and U+0085, which that leaves out).
// (Character by character from each end: a pattern looks again from each space of a long run of them.)
const SPACE = { win32: /[\s\u0085]/, others: /[\t\n\v\f\r ]/ }
function read(a, platform) {
  const space = SPACE[platform] || SPACE.others
  let from = 0, to = a.length
  while (from < to && space.test(a[from])) from++
  while (to > from && space.test(a[to - 1])) to--
  return a.slice(from, to)
}
// The arguments a built app refuses: every switch but what the system adds (as it writes it).
function given({ argv = [], platform = process.platform } = {}) {
  const lead = platform === 'win32' ? /^[-/]/ : /^-/
  const ok = OS_ADDED[platform] || []
  return argv.map(String).filter((a) => lead.test(read(a, platform)) && !ok.some((r) => r.test(a)))
}
// What's set in the environment that it refuses.
const envGiven = (env = process.env, platform = process.platform) => Object.keys(env).filter((k) => env[k] != null && env[k] !== '' && (
  ENV.includes(k) || (k.startsWith('BRIDGE_') && !BRIDGE_OK.includes(k) && !DROP.includes(k)) || (platform === 'linux' && LINUX_PROXY.includes(k.toLowerCase()))
)).sort()
// This Mac app's bundle id, from its own Info.plist (in its signature); null elsewhere, or unread.
function bundleId({ resources = process.resourcesPath, platform = process.platform } = {}) {
  if (platform !== 'darwin' || !resources) return null
  try { return /<key>CFBundleIdentifier<\/key>\s*<string>([^<]+)<\/string>/.exec(fs.readFileSync(path.join(resources, '..', 'Info.plist'), 'utf8'))?.[1] || null } catch { return null }
}
const smokeBuild = (id) => id === SMOKE_ID
// main.js: quits at once when a built app is given any of them, unless it's the smoke test's build.
function check({ app, data, argv = process.argv.slice(1), env = process.env, platform = process.platform, id = bundleId({ platform }) }) {
  if (!app.isPackaged || smokeBuild(id)) return []
  for (const k of DROP) delete env[k]
  const found = [...given({ argv, platform }).map((a) => read(a, platform).replace(/=.*/s, '')), ...envGiven(env, platform)]
  if (!found.length) return []
  const line = `Bridge AI doesn't start with ${found.join(', ')}: started that way, another program could see or change what it does. Open it without ${found.length === 1 ? 'it' : 'them'}.`
  try { process.stderr.write(`${line}\n`) } catch { /* no stderr */ }
  try { fs.mkdirSync(path.join(data, 'logs'), { recursive: true }); fs.appendFileSync(path.join(data, 'logs', 'desktop.log'), `${new Date().toISOString()} ${line}\n`) } catch { /* not this time */ }
  app.exit(1)
  process.exit(1)
}

module.exports = { SMOKE_ID, ENV, BRIDGE_OK, INSTALLER, SERVER_OWN, given, envGiven, bundleId, smokeBuild, check }
