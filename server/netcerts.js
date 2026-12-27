// Your network's own certificates (NODE_EXTRA_CA_CERTS), trusted beside the usual ones by everything
// this server asks over HTTPS: a company's proxy that looks inside HTTPS signs each site's certificate
// with the company's own, and without it no provider, relay or download can be reached. Node reads that
// setting itself as it starts, but the built app's doesn't (Electron takes it away: desktop/cacerts.js),
// so there it's read here: from BRIDGE_NET_CA_CERTS as the app starts the server, or from what your
// login shell sets (agents.js loginPath). What the server starts (agents, terminals, bots) gets
// NODE_EXTRA_CA_CERTS as you set it.
// It only ever adds: certificates, from a file only you or this computer's administrator can change.
// The usual ones stay, and so does every check.
// (index.js imports it first of what connects anywhere.)
import fs from 'node:fs'
import path from 'node:path'
import tls from 'node:tls'
import { X509Certificate } from 'node:crypto'

const NAME = 'BRIDGE_NET_CA_CERTS'
const WANT = 'NODE_EXTRA_CA_CERTS'
const MOST = 4 * 1024 * 1024

// The certificates in it, or an Error that says why it can't be used.
export function certsIn(file) {
  if (!path.isAbsolute(file)) throw new Error('it isn\'t a full path to a file')
  const fd = (() => { try { return fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0)) } catch (e) { throw new Error(e.code === 'ENOENT' ? 'there\'s no such file' : `it can't be read (${e.code || e.message})`) } })()
  let raw
  try {
    const st = fs.fstatSync(fd)
    if (!st.isFile()) throw new Error('it isn\'t a file')
    if (st.size > MOST) throw new Error('it\'s too big for a file of certificates')
    // (Another account's here, or one anyone can write: what's trusted would be theirs to choose.)
    if (process.getuid && ((st.uid !== 0 && st.uid !== process.getuid()) || (st.mode & 0o002))) throw new Error('other people on this computer can change it')
    raw = fs.readFileSync(fd, 'utf8')
  } finally { fs.closeSync(fd) }
  const all = raw.match(/-----BEGIN CERTIFICATE-----[A-Za-z0-9+/=\s]+-----END CERTIFICATE-----/g) || []
  const good = all.filter((pem) => { try { return !!new X509Certificate(pem) } catch { return false } })
  if (!good.length) throw new Error('there\'s no certificate in it (it takes a .pem file, with BEGIN CERTIFICATE)')
  return good
}

let using = null // the file in use
export function use(file, from) {
  if (using) return true
  try {
    const more = certsIn(file)
    if (!tls.setDefaultCACertificates) throw new Error('this Node.js is too old to add them as it runs')
    tls.setDefaultCACertificates([...new Set([...tls.getCACertificates('default'), ...more])])
    using = file
    process.env[WANT] = file
    console.log(`Trusting ${more.length} more certificate${more.length === 1 ? '' : 's'}, your network's own: ${file} (${WANT}, ${from})`)
    return true
  } catch (e) {
    console.error(`${WANT} (${from}) isn't used: ${file}: ${e.message}. Behind a proxy that looks inside HTTPS, Bridge AI can't reach anything until it is.`)
    return false
  }
}
// What your login shell sets, when nothing did before it.
export function fromShell(file) { if (file && !using && !process.env[WANT]) use(file, 'from your login shell') }

const given = process.env[NAME]
delete process.env[NAME]
if (given) use(given, 'as Bridge AI was started')
