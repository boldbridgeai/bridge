// Your network's own certificates (NODE_EXTRA_CA_CERTS: a file, for a company's proxy that looks
// inside HTTPS), handed from what the app was started with to its server (server/netcerts.js, which
// reads them). Electron takes that setting out of its environment with NODE_OPTIONS, before any of the
// app's code runs and again in the server it starts (its fuse for both is off: another program's
// NODE_OPTIONS would be its code in here), and without it nothing the server asks for behind such a
// proxy could be reached. So it's looked for where it still is, and goes by a name of Bridge AI's own:
//   a Mac             native/bridgelauncher.c, which runs before Electron does, gives it that name
//   Linux             what the app's process was started with (/proc/self/environ)
//   Windows           your own environment variables, then the computer's (the registry)
//   your login shell  the server asks it, as it does for your PATH (server/agents.js loginPath): an app
//                     opened from the Dock isn't given what your shell's profile sets
// Only that one setting, and only as a path to a file that's there and can be read: it adds to the
// certificates that are trusted. Nothing here runs a program of anyone's or turns a check off.
const fs = require('node:fs')
const path = require('node:path')
const { execFile } = require('node:child_process')

const NAME = 'BRIDGE_NET_CA_CERTS'
const WANT = 'NODE_EXTRA_CA_CERTS'

// Windows' environment variables, yours then the computer's: reg.exe by its full path.
const KEYS = ['HKCU\\Environment', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment']
const query = (key, env) => new Promise((resolve) => {
  execFile(path.win32.join(env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe'), ['query', key, '/v', WANT], { timeout: 5000, windowsHide: true }, (e, out) => resolve(e ? '' : String(out)))
})
function fromReg(out, env) {
  const m = new RegExp(`^\\s*${WANT}\\s+REG_(EXPAND_)?SZ\\s+(.+?)\\s*$`, 'im').exec(out)
  return m ? (m[1] ? m[2].replace(/%([^%]+)%/g, (all, k) => Object.entries(env).find(([n]) => n.toUpperCase() === k.toUpperCase())?.[1] ?? all) : m[2]) : null
}

// What it's set to, or null.
async function given({ env = process.env, platform = process.platform, started = () => fs.readFileSync('/proc/self/environ', 'utf8'), reg = query } = {}) {
  if (env[NAME] || env[WANT]) return env[NAME] || env[WANT]
  if (platform === 'linux') { try { return started().split('\0').find((l) => l.startsWith(`${WANT}=`))?.slice(WANT.length + 1) || null } catch { return null } }
  if (platform === 'win32') for (const k of KEYS) { const v = fromReg(await reg(k, env), env); if (v) return v }
  return null
}

// { file } when it's a file that can be handed on; { why, code } when it isn't (code: as the server names
// it, netcerts.js WHY); {} when it isn't set.
function usable(file, { platform = process.platform } = {}) {
  if (!file) return {}
  if (!(platform === 'win32' ? path.win32 : path.posix).isAbsolute(file) || /[\0\r\n]/.test(file)) return { why: 'it isn\'t a full path to a file', code: 'path' }
  try {
    if (!fs.statSync(file).isFile()) return { why: 'it isn\'t a file', code: 'folder' }
    fs.accessSync(file, fs.constants.R_OK)
    return { file }
  } catch (e) { return e.code === 'ENOENT' ? { why: 'there\'s no such file', code: 'missing' } : { why: `it can't be read (${e.code || e.message})`, code: 'unreadable' } }
}

module.exports = { NAME, WANT, given, usable, fromReg }
