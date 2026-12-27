// Your network's own certificates (NODE_EXTRA_CA_CERTS), trusted beside the usual ones by everything
// this server asks over HTTPS: a company's proxy that looks inside HTTPS signs each site's certificate
// with the company's own, and without it no provider, relay or download can be reached. Node reads that
// setting itself as it starts, but the built app's doesn't (Electron takes it away: desktop/cacerts.js),
// so there it's read here: from BRIDGE_NET_CA_CERTS as the app starts the server, or from what your
// login shell sets (agents.js loginPath).
// It only ever adds: certificates, from a file only you or this computer's administrator can change
// (whoelse.js; Windows' rules about who may write a file aren't looked at). The usual ones stay, and so does
// every check. What the server starts (agents, terminals, bots) gets NODE_EXTRA_CA_CERTS too: a copy of
// what was checked here, in Bridge AI's own folder, as each would read your file again by itself, whoever
// had changed it since. (One your shell's own profile sets it for again reads that file, as in Terminal.)
// Settings says which file it is, or why it isn't used (state: Relay.jsx).
// (index.js imports it first of what connects anywhere.)
import fs from 'node:fs'
import path from 'node:path'
import tls from 'node:tls'
import { X509Certificate } from 'node:crypto'
import { appKeys } from './appkeys.js'
import { cacheFile, ensureDir, writeFileAtomic } from './paths.js'
import { whoElse } from './whoelse.js'

const NAME = 'BRIDGE_NET_CA_CERTS'
const WANT = 'NODE_EXTRA_CA_CERTS'
const MOST = 4 * 1024 * 1024

// Why one isn't used: by a word (Settings says it in yours), and as the log says it.
const WHY = {
  path: 'it isn\'t a full path to a file',
  missing: 'there\'s no such file',
  unreadable: 'it can\'t be read',
  folder: 'it isn\'t a file',
  big: 'it\'s too big for a file of certificates',
  others: 'other people on this computer can change it',
  above: 'other people on this computer can change a folder on the way to it',
  none: 'there\'s no certificate in it (it takes a .pem file, with BEGIN CERTIFICATE)',
  old: 'this Node.js is too old to add them as it runs',
}
const no = (why, at) => Object.assign(new Error(`${WHY[why]}${at ? ` (${at})` : ''}`), { why, at: at || null })

// ---------- The certificates in it ----------
function pems(file) {
  const fd = (() => { try { return fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0)) } catch (e) { throw no(e.code === 'ENOENT' ? 'missing' : 'unreadable') } })()
  let raw
  try {
    const st = fs.fstatSync(fd)
    if (!st.isFile()) throw no('folder')
    if (st.size > MOST) throw no('big')
    raw = fs.readFileSync(fd, 'utf8')
  } finally { fs.closeSync(fd) }
  const all = raw.match(/-----BEGIN CERTIFICATE-----[A-Za-z0-9+/=\s]+-----END CERTIFICATE-----/g) || []
  const good = all.filter((pem) => { try { return !!new X509Certificate(pem) } catch { return false } })
  if (!good.length) throw no('none')
  return good
}
// ...or an Error that says why it can't be used.
export function certsIn(file) {
  if (!path.isAbsolute(file) || /[\0\r\n]/.test(file)) throw no('path')
  const good = pems(file)
  const who = whoElse(file)
  if (who) throw no(who.why, who.at)
  // (Read again now that nobody else can have changed it since it was looked at.)
  return process.platform === 'win32' ? good : pems(file)
}

let is = null // { file, why, at }: the file in use (why null), or the one that isn't and why
export const state = () => is
export function use(file, from) {
  if (is && !is.why) return true
  try {
    const more = certsIn(file)
    if (!tls.setDefaultCACertificates) throw no('old')
    tls.setDefaultCACertificates([...new Set([...tls.getCACertificates('default'), ...more])])
    is = { file, why: null }
    process.env[WANT] = copyOf(more) || file
    console.log(`Trusting ${more.length} more certificate${more.length === 1 ? '' : 's'}, your network's own: ${file} (${WANT}, ${from})`)
    return true
  } catch (e) {
    is = { file, why: WHY[e.why] ? e.why : 'unreadable', at: e.at || null }
    console.error(`${WANT} (${from}) isn't used: ${file}: ${e.message}. Behind a proxy that looks inside HTTPS, Bridge AI can't reach anything until it is.`)
    return false
  }
}
// What was read, for what the server starts: a file of Bridge AI's own that only you can read or write.
function copyOf(all) {
  try {
    const to = path.join(ensureDir(cacheFile()), 'network-certificates.pem')
    writeFileAtomic(to, `${all.join('\n')}\n`, { mode: 0o600 })
    return to
  } catch (e) { console.error(`Your network's certificates couldn't be copied for your agents, so they read your file: ${e.message}`); return null }
}
// What your login shell sets, when nothing did before it.
export function fromShell(file) { if (file && !(is && !is.why) && !process.env[WANT]) use(file, 'from your login shell') }

const given = process.env[NAME]
delete process.env[NAME]
if (given) use(given, 'as Bridge AI was started')
// (Not handed on by the app, and why: desktop/cacerts.js.)
else if (appKeys().certs) is = { file: appKeys().certs.file, why: WHY[appKeys().certs.why] ? appKeys().certs.why : 'unreadable', at: null }
// (From source or the CLI, Node has read it itself already.)
else if (process.env[WANT]) { try { pems(process.env[WANT]); is = { file: process.env[WANT], why: null } } catch (e) { is = { file: process.env[WANT], why: e.why || 'unreadable', at: null } } }
