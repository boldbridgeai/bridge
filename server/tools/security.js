// Post-Quantum Check's A Website (src/tools.js pq-check): whether a website, its sign-in, API and
// payment addresses, its mail servers and its SSH server take quantum-safe key exchange, as
// arewesecured.com checks: each asked only for a handshake, offering only the post-quantum hybrids
// (securityhello.js), never logged in to, sent nothing else, and let go. Each address says its TLS
// version and whether TLS 1.0 or 1.1 is still taken, a mail server whether it offers STARTTLS, an
// SSH server which key exchange it offers first, and the certificate's kind, issuer and how long it
// has left (reported, not counted: no public quantum-safe certificates are issued yet).
//
// What it reaches, and how often:
//   - Typed as a name or a web address: that website (and www), the sign-in, API and payment names
//     its public DNS has (a few common ones, looked up, never guessed at by connecting), its mail
//     servers (MX) on port 25 with STARTTLS, and SSH on port 22. Typed with a port (example.com:587):
//     that one only. Never another port, never a range: no scanning.
//   - Never this computer or your local network (webget.js near: loopback, private, link-local,
//     metadata, CGNAT and Tailscale's), as every address a name has is checked before connecting
//     and the connection goes to the address checked; unless you typed that very address (an IP,
//     localhost or a .local name) yourself, in Bridge AI on this computer or on your phone (person).
//   - Each connection has its time (CONNECT_MS, ANSWER_MS), one check at most MOST_HANDSHAKES of them
//     and DEADLINE_MS in all, and a computer at most PER_MINUTE checks a minute.
//
// Only Node.js's own TLS finishes a handshake (the TLS version, the classical group it used, the
// certificate), the way any app on this computer would; the post-quantum hybrids and TLS 1.0 and
// 1.1 are asked with a ClientHello of Bridge AI's own (securityhello.js), the same on every computer.
//
// Tests never reach the network: BRIDGE_TEST_PQ names a JSON file of names (dns: { name: { a, mx } },
// "*.name" for any name under it), where a connection to each address and port goes instead
// (connect: a stand-in's port on this computer, or "never": it doesn't connect), a certificate
// authority to trust (ca), and shorter times and limits (ms, most, perMinute); with it, nothing else
// is looked up or connected to.
import net from 'node:net'
import tls from 'node:tls'
import dns from 'node:dns'
import fs from 'node:fs'
import crypto from 'node:crypto'
import { domainToASCII } from 'node:url'
import { near, nearName } from './webget.js'
import * as hello from './securityhello.js'
import { why } from './why.js'

// Ports with a protocol of their own; any other one you type is TLS from the start (as 8443 is).
export const PORTS = { 443: 'tls', 465: 'tls', 587: 'smtp', 993: 'tls', 995: 'tls', 22: 'ssh', 25: 'smtp' }
const ROLE_OF_PORT = { 443: 'website', 465: 'mail', 587: 'mail', 993: 'mail', 995: 'mail', 25: 'mail', 22: 'ssh' }
// The names a domain's sign-in and payment pages are usually at, in the order they're tried; the
// first two of each that its DNS has are checked (none is connected to unless it's there).
const SIGNIN = ['login', 'auth', 'accounts', 'sso', 'id', 'signin']
const PAYMENT = ['pay', 'payments', 'checkout', 'billing']
const EACH_ROLE = 2
const MAIL_SERVERS = 2
// SSH's post-quantum key exchange (OpenSSH: ML-KEM since 9.9, NTRU Prime since 8.5, its default 9.0
// to 9.8), as servers name it.
export const SSH_PQ = ['mlkem768x25519-sha256', 'sntrup761x25519-sha512', 'sntrup761x25519-sha512@openssh.com', 'mlkem768nistp256-sha256', 'mlkem1024nistp384-sha384'] // private-ok: SSH key exchanges' names (OpenSSH's own), not an address

const CONNECT_MS = 6000
const ANSWER_MS = 10_000
const MAIL_MS = 15_000 // a mail server may wait a few seconds before it greets
const DEADLINE_MS = 90_000
export const MOST_HANDSHAKES = 40
export const PER_MINUTE = 5
const AT_ONCE = 3
// Names looked up at once: the system's lookup (getaddrinfo) holds one of the four threads Node.js
// has for files and lookups until its resolver gives up, however slow a name's DNS is made to be.
export const LOOKUPS_AT_ONCE = 2

// ---------- Tests' stand-ins ----------
function standIn() {
  const f = process.env.BRIDGE_TEST_PQ
  if (!f) return null
  try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return { dns: {}, connect: {} } }
}
const ms = (t, k, d) => Number(t?.ms?.[k]) || d

// ---------- What you typed ----------
// { host, port (null: the whole check), proto, typed: the host as typed (an address, localhost or a
// .local name: one that may be on your network, if you're the one asking) } or a sentence why not.
export function targetOf(text) {
  let s = String(text || '').trim()
  if (!s) throw why('Type a website, or a mail or SSH server.', 'Like example.com, or mail.example.com:587.')
  if (s.length > 300) throw why('That\'s too long for an address.', null)
  let proto = null
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(s)
  if (scheme) {
    const k = scheme[1].toLowerCase()
    proto = k === 'ssh' ? 'ssh' : k === 'smtp' ? 'smtp' : ['https', 'http', 'smtps', 'imaps', 'pop3s', 'wss', 'ws'].includes(k) ? 'tls' : 'other'
    if (proto === 'other') throw why(`Post-Quantum Check doesn't check ${k}:// addresses.`, 'Type the name alone, or https://, ssh:// or smtp://.')
    s = s.slice(scheme[0].length)
  }
  // An email address: its domain (where its mail goes). A user before an SSH host: dropped.
  s = s.replace(/^[^/@\s]*@/, '').replace(/[/?#].*$/, '')
  let host = s
  let port = null
  const v6 = /^\[([0-9a-f:.]+(?:%[\w.-]+)?)\](?::(\d+))?$/i.exec(s)
  if (v6) { host = v6[1]; port = v6[2] ?? null } else if (net.isIP(s) === 6) host = s
  else { const m = /^(.*?)(?::(\d*))?$/.exec(s); host = m[1]; port = m[2] === undefined ? null : m[2] }
  if (port !== null) {
    if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) throw why('That isn\'t a port: ports go from 1 to 65535.', null)
    port = Number(port)
  }
  if (!net.isIP(host)) {
    // (A name in another script as DNS has it: bücher.example is xn--bcher-kva.example.)
    host = domainToASCII(host).replace(/\.$/, '')
    if (!host || !/^[a-z0-9-]+(\.[a-z0-9-]+)*$/i.test(host) || host.split('.').some((l) => !l || l.length > 63 || l.startsWith('-') || l.endsWith('-'))) throw why('That isn\'t a name on the internet.', 'Check the spelling: like example.com.')
    if (!host.includes('.') && host !== 'localhost') throw why(`${host} isn't a whole name.`, `Type it with its ending, like ${host}.com.`)
  }
  host = host.toLowerCase()
  if (!port && proto === 'tls' && scheme && /^(smtps|imaps|pop3s)$/i.test(scheme[1])) port = { smtps: 465, imaps: 993, pop3s: 995 }[scheme[1].toLowerCase()]
  if (!port && proto === 'ssh') port = 22
  if (!port && proto === 'smtp') port = 25
  if (port && !proto) proto = PORTS[port] || 'tls'
  return { host, port, proto: proto || 'tls', typed: nearName(host) }
}

// ---------- Names and addresses ----------
// (A test's names: the name itself, else the nearest "*." above it.)
const testName = (t, name) => { if (t.dns?.[name]) return t.dns[name]; const l = name.split('.'); for (let i = 1; i < l.length; i++) { const w = t.dns?.[`*.${l.slice(i).join('.')}`]; if (w) return w } return null }
const notFound = (name) => Object.assign(new Error(`getaddrinfo ENOTFOUND ${name}`), { code: 'ENOTFOUND' })
// A check's lookups: LOOKUPS_AT_ONCE at a time (a turn held until the lookup itself ends, as its
// thread is), each given up after its time (waiting its turn included) or at Stop; one given up
// before its turn is never made.
function dnsOf(t, signal) {
  let busy = 0
  const queue = []
  const waiting = new Set()
  const next = () => {
    while (busy < LOOKUPS_AT_ONCE && queue.length) {
      const x = queue.shift()
      if (x.over) continue
      busy++
      Promise.resolve().then(x.fn).then(x.ok, x.no).finally(() => { busy--; next() })
    }
  }
  signal?.addEventListener('abort', () => { for (const x of waiting) x.no(fail('aborted')) }, { once: true })
  const one = (fn) => new Promise((ok, no) => {
    if (signal?.aborted) return no(fail('aborted'))
    const x = { fn }
    const settle = (f, v) => { if (x.over) return; x.over = true; clearTimeout(tm); waiting.delete(x); f(v) }
    const tm = setTimeout(() => settle(no, fail('ETIMEDOUT')), ms(t, 'dns', 5000))
    tm.unref?.()
    x.ok = (v) => settle(ok, v)
    x.no = (e) => settle(no, e)
    waiting.add(x)
    queue.push(x)
    next()
  })
  return {
    lookup: (name) => one(() => (t ? (testName(t, name)?.a?.length ? Promise.resolve(testName(t, name).a.map((address) => ({ address, family: net.isIP(address) }))) : Promise.reject(notFound(name)))
      : dns.promises.lookup(name, { all: true, verbatim: true }))),
    mx: (name) => one(() => (t ? Promise.resolve(t.dns?.[name]?.mx || []) : dns.promises.resolveMx(name))),
  }
}
// Where a name leads: every address it has, out on the internet (a name with one here is refused
// whole, as webget.js refuses it), or, when you typed an address of your own network (nearOk), that.
async function addressesOf(name, { nearOk, look, t }) {
  if (net.isIP(name)) {
    if (near(name) && !nearOk) return { why: `${name} is on this computer or your local network.`, near: true }
    return { list: [name] }
  }
  let list
  try { list = await look.lookup(name) } catch (e) { return { why: wordsFor(e, { name }), none: true } }
  list = (list || []).map((x) => x.address).filter((a) => net.isIP(a))
  if (!list.length) return { why: `${name} has no address on the internet.`, none: true }
  if (!nearOk && list.some((a) => near(a))) return { why: `${name} leads to this computer or your local network, so it isn't checked.`, near: true }
  // (IPv4 first: a computer with no IPv6 route would wait on each IPv6 address.)
  return { list: [...new Set(list)].sort((a, b) => net.isIP(a) - net.isIP(b)).slice(0, 4) }
}

// ---------- Words for what went wrong ----------
function wordsFor(e, { name = '', port = null } = {}) {
  const c = e?.code || ''
  if (c === 'ENOTFOUND' || c === 'ENODATA' || c === 'EAI_NONAME') return `${name} isn't a name on the internet.`
  if (c === 'ECONNREFUSED') return port ? `Nothing answers on port ${port}.` : 'It turned the connection away.'
  if (c === 'ETIMEDOUT' || c === 'timeout') return port === 25 ? 'No answer on port 25. Many home and office networks block it (mail servers use it between themselves): try from another network.' : 'No answer in time.'
  if (c === 'ENETUNREACH' || c === 'EHOSTUNREACH' || c === 'EADDRNOTAVAIL') return 'This computer has no way to reach it.'
  if (c === 'ECONNRESET' || c === 'EPIPE') return 'It closed the connection.'
  if (c === 'EAI_AGAIN' || c === 'ESERVFAIL') return `${name}'s name couldn't be looked up just now.`
  if (c === 'budget') return `Not checked: one check tries at most ${e.most || MOST_HANDSHAKES} handshakes.`
  if (c === 'deadline') return 'Not checked: the check took too long.'
  if (c === 'aborted') return 'Stopped.'
  return 'It couldn\'t be reached.'
}
const fail = (code) => Object.assign(new Error(code), { code })
// A connection that couldn't be made, as a row says it: not reached (none), not tried (skipped: the
// check's budget or time ran out), or stopped. unreachable: another of its addresses may do.
const faulted = (e, ep) => ({ state: e?.code === 'aborted' ? 'stopped' : ['budget', 'deadline'].includes(e?.code) ? 'skipped' : 'none', why: wordsFor(e, { name: ep.host, port: ep.port }), pq: null, unreachable: ['ENETUNREACH', 'EHOSTUNREACH', 'EADDRNOTAVAIL'].includes(e?.code) })

// ---------- One check's connections ----------
// Every connection goes through here: counted against the check's budget and deadline, stopped with
// it, and (in a test) sent only to a stand-in. Each wait on one (wait) ends by the deadline too, so a
// server answering each step just before its time can't hold the check past it.
function session(c, t) {
  let used = 0
  const most = Number(t?.most) || MOST_HANDSHAKES
  const until = Date.now() + ms(t, 'deadline', DEADLINE_MS)
  const wait = (limit) => Math.max(1, Math.min(limit, until - Date.now()))
  const dial = (address, port, limit = wait(ms(t, 'connect', CONNECT_MS))) => new Promise((ok, no) => {
    if (c.signal?.aborted) return no(fail('aborted'))
    if (Date.now() >= until) return no(fail('deadline'))
    if (used >= most) return no(Object.assign(fail('budget'), { most }))
    used++
    let to = { host: address, port }
    if (t) {
      const via = t.connect?.[`${address.includes(':') ? `[${address}]` : address}:${port}`]
      if (!via) return no(fail('ECONNREFUSED'))
      if (via === 'never') { const tm = setTimeout(() => no(fail('ETIMEDOUT')), limit); c.signal?.addEventListener('abort', () => { clearTimeout(tm); no(fail('aborted')) }, { once: true }); return undefined }
      to = { host: '127.0.0.1', port: Number(via) }
    }
    const s = net.connect(to)
    const done = (fn, v) => { clearTimeout(tm); c.signal?.removeEventListener('abort', stop); fn(v) }
    const stop = () => { s.destroy(); done(no, fail('aborted')) }
    const tm = setTimeout(() => { s.destroy(); done(no, fail(Date.now() >= until ? 'deadline' : 'ETIMEDOUT')) }, limit)
    c.signal?.addEventListener('abort', stop, { once: true })
    s.once('connect', () => { s.removeAllListeners('error'); s.on('error', () => {}); done(ok, s) })
    s.once('error', (e) => done(no, e))
  })
  return { dial, wait, over: () => Date.now() >= until, used: () => used }
}

// Reads what a socket says until done(buffer) says it's enough, it closes, or limit ms pass.
// { buf, closed, timeout }.
const listen = (s, done, limit, signal) => new Promise((ok) => {
  let buf = Buffer.alloc(0)
  let over = false
  const end = (how) => { if (over) return; over = true; clearTimeout(tm); s.removeListener('data', on); signal?.removeEventListener('abort', ab); ok({ buf, ...how }) }
  const on = (d) => { buf = Buffer.concat([buf, d]); if (buf.length > hello.MOST * 2) return end({ big: true }); const r = done(buf); if (r) end({ r }) }
  const ab = () => end({ aborted: true })
  const tm = setTimeout(() => end({ timeout: true }), limit)
  signal?.addEventListener('abort', ab, { once: true })
  s.on('data', on)
  s.once('close', () => end({ closed: true }))
})

// ---------- Mail: STARTTLS (RFC 3207) ----------
// The greeting, EHLO, and STARTTLS if it offers it: { ok } (TLS may start on s), { none } (it doesn't
// offer STARTTLS), or { why }.
const reply = (s, limit, signal) => listen(s, (b) => { const lines = b.toString('latin1').split('\r\n'); const last = lines.findLast((l, i) => i < lines.length - 1 && /^\d{3}( |$)/.test(l)); return last ? lines.slice(0, lines.indexOf(last) + 1) : (b.length > 16384 ? ['500 too long'] : null) }, limit, signal)
async function startTls(s, { limit, signal }) {
  const g = await reply(s, limit(), signal)
  if (!g.r) return { why: g.timeout ? 'The mail server didn\'t greet in time.' : 'The mail server closed the connection.' }
  if (!/^220/.test(g.r.at(-1))) return { why: `The mail server turned the check away (it said ${g.r.at(-1).slice(0, 3)}).` }
  s.write('EHLO localhost\r\n')
  const e = await reply(s, limit(), signal)
  if (!e.r || !/^250/.test(e.r.at(-1))) return { why: 'The mail server didn\'t take the greeting.' }
  if (!e.r.some((l) => /^250[- ]STARTTLS\b/i.test(l))) { s.write('QUIT\r\n'); return { none: true } }
  s.write('STARTTLS\r\n')
  const r = await reply(s, limit(), signal)
  if (!r.r || !/^220/.test(r.r.at(-1))) return { why: 'The mail server offers STARTTLS, but wouldn\'t start it.' }
  return { ok: true }
}

// ---------- TLS ----------
// A connection to an address, ready for TLS (for mail on 25 and 587, after STARTTLS).
async function opened(ep, net_, t, signal) {
  const s = await net_.dial(ep.address, ep.port)
  if (ep.proto !== 'smtp') return { s }
  const st = await startTls(s, { limit: () => net_.wait(ms(t, 'mail', MAIL_MS)), signal })
  if (st.ok) return { s }
  s.destroy()
  if (st.why && net_.over()) throw fail('deadline')
  return st
}
// A ClientHello of Bridge AI's own, and what came back: { hello } | { alert } | { closed } | ...
async function ask(ep, bytes, net_, t, signal) {
  const o = await opened(ep, net_, t, signal)
  if (!o.s) return o
  o.s.write(bytes)
  const r = await listen(o.s, (b) => { const a = hello.answer(b); return a.done ? a : null }, net_.wait(ms(t, 'answer', ANSWER_MS)), signal)
  o.s.destroy()
  if (r.r) return r.r
  if (r.timeout && net_.over()) throw fail('deadline')
  return r.timeout ? { timeout: true } : { closed: true }
}
// Node.js's own handshake, finished, as any app here would make it: the version, the group it used,
// the certificate and whether this computer trusts it.
async function finished(ep, net_, t, signal) {
  const o = await opened(ep, net_, t, signal)
  if (!o.s) return o
  return new Promise((ok) => {
    const extra = t?.ca ? (() => { try { return fs.readFileSync(t.ca, 'utf8') } catch { return null } })() : null
    const s = tls.connect({
      socket: o.s, host: ep.host, servername: net.isIP(ep.host) ? undefined : ep.host, rejectUnauthorized: false,
      ALPNProtocols: ep.role === 'website' || ep.port === 443 ? ['h2', 'http/1.1'] : undefined,
      ...(extra ? { ca: [...tls.rootCertificates, extra] } : {}),
    })
    let over = false
    const end = (v) => { if (over) return; over = true; clearTimeout(tm); signal?.removeEventListener('abort', ab); s.destroy(); o.s.destroy(); ok(v) }
    const ab = () => end({ aborted: true })
    const tm = setTimeout(() => end(net_.over() ? { fault: fail('deadline') } : { timeout: true }), net_.wait(ms(t, 'answer', ANSWER_MS)))
    signal?.addEventListener('abort', ab, { once: true })
    s.once('secureConnect', () => {
      const k = (() => { try { return s.getEphemeralKeyInfo() || {} } catch { return {} } })()
      end({ version: hello.VERSIONS[{ 'TLSv1.3': 0x0304, 'TLSv1.2': 0x0303, 'TLSv1.1': 0x0302, TLSv1: 0x0301 }[s.getProtocol()]] || s.getProtocol(), group: groupName(k.name), cert: certOf(s, ep) })
    })
    s.once('error', (e) => end({ error: e.code || 'tls' }))
  })
}
// Node.js's name for a group, as people know it (OpenSSL says prime256v1; BoringSSL, X25519MLKEM768).
const groupName = (n) => ({ prime256v1: 'P-256', secp384r1: 'P-384', secp521r1: 'P-521', 'P-256': 'P-256', 'P-384': 'P-384' }[n] || (n ? String(n).slice(0, 40) : null))
const CURVES = { prime256v1: 'P-256', secp384r1: 'P-384', secp521r1: 'P-521' }
// The certificate, in a few facts: its kind (ECDSA P-256, RSA 2048), who issued it, how long it has
// left, and whether this computer trusts it for this name, else why not (a word: expired, self,
// name, chain, early).
function certOf(s, ep) {
  let x = null
  try { x = s.getPeerX509Certificate?.() || null } catch { x = null }
  if (!x) return null
  let kind = null
  try {
    const k = x.publicKey
    const d = k.asymmetricKeyDetails || {}
    kind = k.asymmetricKeyType === 'rsa' || k.asymmetricKeyType === 'rsa-pss' ? `RSA ${d.modulusLength || ''}`.trim()
      : k.asymmetricKeyType === 'ec' ? `ECDSA ${CURVES[d.namedCurve] || d.namedCurve || ''}`.trim()
        : k.asymmetricKeyType === 'ed25519' ? 'Ed25519' : /^ml-dsa/i.test(k.asymmetricKeyType || '') ? k.asymmetricKeyType.toUpperCase() : k.asymmetricKeyType || null
  } catch { kind = null }
  const field = (dn, key) => (String(dn || '').split('\n').map((l) => l.split('=')).find(([k]) => k === key)?.slice(1).join('=') || null)
  const until = Date.parse(x.validTo)
  const days = Number.isFinite(until) ? Math.floor((until - Date.now()) / 864e5) : null
  const code = s.authorized ? null : String(s.authorizationError || '')
  const trust = !code ? null : /EXPIRED/.test(code) ? 'expired' : /NOT_YET_VALID/.test(code) ? 'early' : /SELF_SIGNED/.test(code) ? 'self' : /ALTNAME|HOSTNAME/i.test(code) ? 'name' : 'chain'
  return { kind, issuer: (field(x.issuer, 'O') || field(x.issuer, 'CN') || '').slice(0, 80) || null, days, trusted: !code, why: trust, for: ep.host }
}

// One TLS address (a website, or mail with or without STARTTLS): its handshake, then the hybrids,
// then TLS 1.0 and 1.1, each a connection of its own.
async function checkTls(ep, net_, t, c) {
  const out = { pq: null, group: null, version: null, old: null, cert: null }
  const main = await finished(ep, net_, t, c.signal).catch((e) => ({ fault: e }))
  if (main.none) return { ...out, state: 'ok', starttls: false }
  if (main.fault) return { ...out, ...faulted(main.fault, ep) }
  if (main.why) return { ...out, state: 'none', why: main.why }
  if (main.aborted) return { ...out, state: 'stopped', why: 'Stopped.' }
  if (main.timeout && !main.version) return { ...out, state: 'none', why: 'It took the connection, but didn\'t finish a TLS handshake in time.' }
  if (main.version) Object.assign(out, { version: main.version, group: main.group, cert: main.cert })
  if (ep.proto === 'smtp') out.starttls = true
  // The hybrids: accepted (its ServerHello picks one), asked for (a HelloRetryRequest for another of
  // them), or refused. Where Node.js's own TLS used a hybrid (BoringSSL's), that's as good.
  const pq = await ask(ep, hello.hybrids(ep.host, { web: ep.role === 'website' }), net_, t, c.signal).catch((e) => ({ fault: e }))
  const picked = pq.hello && hello.HYBRIDS.includes(pq.hello.group) ? hello.GROUPS[pq.hello.group] : null
  if (picked) { out.pq = true; out.group = picked } else if (hello.HYBRIDS.some((g) => hello.GROUPS[g] === main.group)) out.pq = true
  else if (pq.fault?.code === 'budget' || pq.fault?.code === 'deadline' || pq.fault?.code === 'aborted') { out.pq = null; out.why = wordsFor(pq.fault) } else if (main.version || pq.alert != null || pq.hello || pq.closed) out.pq = false
  if (!main.version && !pq.hello && pq.alert == null && !picked) return { ...out, state: 'none', why: pq.bad ? `It doesn't answer as a TLS server on port ${ep.port}.` : pq.fault ? wordsFor(pq.fault, { name: ep.host, port: ep.port }) : 'It didn\'t finish a TLS handshake.' }
  // TLS 1.0 and 1.1: still taken, or refused.
  out.old = []
  for (const v of [0x0301, 0x0302]) {
    const r = await ask(ep, hello.legacy(ep.host, v), net_, t, c.signal).catch((e) => ({ fault: e }))
    if (r.fault) { out.old = out.old.length ? out.old : null; out.oldWhy = wordsFor(r.fault); break }
    if (r.hello && r.hello.version === v) out.old.push(hello.VERSIONS[v])
  }
  // (Only old TLS works: what it answered is its version.)
  if (!out.version && out.old?.length) out.version = out.old.at(-1)
  return { ...out, state: 'ok' }
}

// ---------- SSH ----------
// Its identification line, then its KEXINIT (RFC 4253 7.1): the key exchanges it offers, in its
// order. Nothing else: no keys, no login. { kex: [...], best, software } or { why }.
async function checkSsh(ep, net_, t, c) {
  let s
  try { s = await net_.dial(ep.address, ep.port) } catch (e) { return { ...faulted(e, ep), why: e.code === 'ECONNREFUSED' ? `No SSH server answers on port ${ep.port}.` : wordsFor(e, { name: ep.host, port: ep.port }) } }
  try {
    const limit = () => net_.wait(ms(t, 'answer', ANSWER_MS))
    const late = () => ({ ...faulted(fail('deadline'), ep) })
    // (Lines before its identification line are allowed: RFC 4253 4.2.)
    const id = await listen(s, (b) => {
      const text = b.toString('latin1')
      const m = /(^|\n)(SSH-[^\r\n]*)\r?\n/.exec(text)
      if (m) return { line: m[2], rest: b.subarray(m.index + m[0].length) }
      return b.length > 8192 || text.split('\n').length > 20 ? { bad: true } : null
    }, limit(), c.signal)
    if (id.timeout && net_.over()) return late()
    if (!id.r?.line || !/^SSH-(2\.0|1\.99)-/.test(id.r.line)) return { state: 'none', why: id.timeout && !id.buf.length ? 'It took the connection, but no SSH server answered.' : 'It isn\'t an SSH server.', pq: null }
    s.write('SSH-2.0-BridgeAI\r\n')
    const whole = (b) => { if (b.length < 5) return null; const n = b.readUInt32BE(0); if (n > 35000 || n < 2) return { bad: true }; return b.length >= 4 + n ? { packet: b.subarray(4, 4 + n) } : null }
    // Its KEXINIT, which may have come with its identification line.
    let got = whole(id.r.rest)
    if (!got) { const k = await listen(s, (b) => whole(Buffer.concat([id.r.rest, b])), limit(), c.signal); if (k.timeout && net_.over()) return late(); got = k.r }
    const kex = got?.packet ? kexOf(got.packet) : null
    if (!kex) return { state: 'none', why: 'The SSH server didn\'t say which key exchange it offers.', pq: null }
    // (Its software as it names itself, in the printable ASCII an identification line is: RFC 4253 4.2.)
    const software = /^[\x21-\x7e]{1,40}/.exec(id.r.line.split('-').slice(2).join('-'))?.[0] || null
    const best = SSH_PQ.find((k) => kex.includes(k)) || kex.find((k) => !/^(ext-info|kex-strict)/.test(k)) || null
    return { state: 'ok', pq: kex.some((k) => SSH_PQ.includes(k)), group: best, software }
  } finally { s.destroy() }
}
// A binary packet's KEXINIT: its padding, the message number 20, a 16-byte cookie, then the name-lists.
// Only names as SSH has them (RFC 4251 6: printable ASCII, at most 64 characters): anything else a
// server sends there is never kept or shown.
export function kexOf(packet) {
  if (packet.length < 2 + 16 + 4) return null
  const pad = packet[0]
  const p = packet.subarray(1, packet.length - pad)
  if (p[0] !== 20 || p.length < 21) return null
  const n = p.readUInt32BE(17)
  if (21 + n > p.length) return null
  return p.subarray(21, 21 + n).toString('latin1').split(',').filter((k) => /^[\x21-\x7e]{1,64}$/.test(k)).slice(0, 60)
}

// ---------- What one check reaches ----------
// The addresses, each with what it's for: { role, host, port, proto }, its addresses looked up (or
// why it isn't checked), for the whole check or for one address you typed with a port.
async function plan(target, { person, look, t }) {
  const nearOk = target.typed && !!person
  // Typed as one on your network, from somewhere that isn't you: never looked up or connected to.
  if (target.typed && !person) throw why(`${target.host} is on this computer or your local network, which Post-Quantum Check only checks when you ask in Bridge AI on this computer or on your phone.`, null)
  const one = async (role, host, port, proto, { optional = false, typed = false } = {}) => ({ role, host, port, proto, optional, ...(await addressesOf(host, { nearOk: typed && nearOk, look, t })) })
  if (target.port) return { eps: [await one(ROLE_OF_PORT[target.port] || 'server', target.host, target.port, target.proto, { typed: true })], whole: false }
  if (target.typed || net.isIP(target.host)) return { eps: [await one('website', target.host, 443, 'tls', { typed: true })], whole: false }
  const base = target.host.replace(/^www\./, '')
  const names = [...new Set([target.host, base, `www.${base}`])]
  const site = await Promise.all(names.map((h) => one('website', h, 443, 'tls', { typed: h === target.host, optional: h !== target.host })))
  // A domain whose DNS answers for any name (a wildcard) has no sign-in or payment names of its own:
  // a name leading where a made-up one does isn't one.
  const wild = await addressesOf(`pq-${crypto.randomBytes(5).toString('hex')}.${base}`, { nearOk: false, look, t })
  const same = (x) => wild.list && x.list && x.list.length === wild.list.length && x.list.every((a) => wild.list.includes(a))
  const firstOf = async (role, labels, most) => {
    const found = await Promise.all(labels.map((l) => one(role, `${l}.${base}`, 443, 'tls', { optional: true })))
    return found.filter((x) => (x.list || x.near) && !same(x)).slice(0, most)
  }
  const [signin, api, payment] = await Promise.all([firstOf('signin', SIGNIN, EACH_ROLE), firstOf('api', ['api'], 1), firstOf('payment', PAYMENT, EACH_ROLE)])
  // Mail: its MX servers, by preference; a "null MX" (RFC 7505: ".") takes none.
  let mail = []
  let mailNote = null
  try {
    const mx = (await look.mx(base)).filter((m) => m && typeof m.exchange === 'string').sort((a, b) => (a.priority || 0) - (b.priority || 0))
    if (mx.length === 1 && (mx[0].exchange === '' || mx[0].exchange === '.')) mailNote = 'none'
    else {
      const hosts = [...new Set(mx.map((m) => m.exchange.toLowerCase().replace(/\.$/, '')).filter(Boolean))].slice(0, MAIL_SERVERS)
      mail = await Promise.all(hosts.map((h) => one('mail', h, 25, 'smtp')))
      if (!hosts.length) mailNote = 'unlisted'
    }
  } catch { mailNote = 'unlisted' }
  const ssh = await one('ssh', base, 22, 'ssh', { optional: true })
  // The website's names that have no address at all (example.com, but only www has one) are left
  // out, but one is always shown.
  const sites = site.filter((x) => !x.none || !x.optional)
  return { eps: [...(sites.length ? sites : site.slice(0, 1)), ...signin, ...api, ...payment, ...mail, ...(ssh.none ? [] : [ssh])], whole: true, mailNote, base }
}

// ---------- How often ----------
let runs = []
export const forgetRuns = () => { runs = [] }
// Seconds until another check may start (0: now).
export function waitFor(t = standIn()) {
  const most = Number(t?.perMinute) || PER_MINUTE
  const now = Date.now()
  runs = runs.filter((x) => now - x < 60_000)
  return runs.length < most ? 0 : Math.ceil((runs[0] + 60_000 - now) / 1000)
}

// What the screen shows before a check (index.js screen): whether whoever's asking may check an
// address on their own network, and how often checks may run.
export const info = ({ person = null } = {}) => { const t = standIn(); return { person, perMinute: Number(t?.perMinute) || PER_MINUTE, most: Number(t?.most) || MOST_HANDSHAKES, wait: waitFor(t) } }

// ---------- The check ----------
// c: a job's context (index.js), with c.opts.host as typed, and person: who asked ('window' or
// 'phone'), else null. What it found goes in the job's data as it goes, and is kept.
export async function pqCheck(c, { keep = () => {}, person = null } = {}) {
  const t = standIn()
  const target = targetOf(c.opts?.host)
  const wait = waitFor(t)
  if (wait) throw why(`Post-Quantum Check runs at most ${Number(t?.perMinute) || PER_MINUTE} times a minute.`, `Try again in ${wait} second${wait === 1 ? '' : 's'}.`)
  runs.push(Date.now())
  const look = dnsOf(t, c.signal)
  const at = new Date().toISOString()
  c.data({ target: target.host, port: target.port, phase: 'names', rows: [], at })
  const p = await plan(target, { person, look, t })
  if (c.signal?.aborted) throw why('Stopped.', null)
  const net_ = session(c, t)
  const rows = p.eps.map((ep) => ({ role: ep.role, host: ep.host, port: ep.port, proto: ep.proto, state: ep.list ? 'waiting' : ep.near ? 'near' : 'none', why: ep.why || null, pq: null }))
  const said = () => c.data({ target: target.host, port: target.port, phase: 'checking', rows: rows.map((r) => ({ ...r })), done: rows.filter((r) => r.state !== 'waiting' && r.state !== 'checking').length, total: rows.length, at, whole: p.whole, mailNote: p.mailNote || null })
  said()
  // A few addresses at a time, each one's connections one after another.
  const queue = p.eps.map((ep, i) => ({ ep, i })).filter((x) => x.ep.list)
  const work = async () => {
    for (let x = queue.shift(); x; x = queue.shift()) {
      if (c.signal?.aborted) return
      const { ep, i } = x
      rows[i].state = 'checking'
      said()
      let r = null
      for (const address of ep.list.slice(0, 2)) {
        const at1 = { ...ep, address }
        r = ep.proto === 'ssh' ? await checkSsh(at1, net_, t, c) : await checkTls(at1, net_, t, c)
        // (Another of its addresses only when this computer had no way to reach that one.)
        if (!r.unreachable) break
      }
      delete r.unreachable
      Object.assign(rows[i], r)
      said()
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, work))
  if (c.signal?.aborted) throw why('Stopped.', null)
  const result = { target: target.host, port: target.port, whole: p.whole, mailNote: p.mailNote || null, rows, handshakes: net_.used(), at, ...summary(rows) }
  c.data(result)
  c.text(reportLine(result))
  keep(result)
  return result
}

// How many of the addresses reached take quantum-safe key exchange, and what to ask the owner for:
// { safe, counted, asks: [{ kind, hosts }] }. kind: pq (no hybrid), old (TLS 1.0 or 1.1 taken),
// starttls (a mail server without it), ssh (no post-quantum key exchange), cert (expired, not
// trusted, for another name), soon (a certificate with under 14 days left).
export function summary(rows) {
  const counted = rows.filter((r) => r.state === 'ok' && (r.pq != null || r.starttls === false))
  const safe = counted.filter((r) => r.pq === true)
  const asks = []
  const add = (kind, r) => { const a = asks.find((x) => x.kind === kind) || (asks.push({ kind, hosts: [] }), asks.at(-1)); if (!a.hosts.includes(r.host)) a.hosts.push(r.host) }
  for (const r of rows.filter((x) => x.state === 'ok')) {
    if (r.starttls === false) add('starttls', r)
    else if (r.pq === false) add(r.proto === 'ssh' ? 'ssh' : 'pq', r)
    if (r.old?.length) add('old', r)
    if (r.cert && !r.cert.trusted && r.proto !== 'smtp') add('cert', r)
    if (r.cert && r.cert.trusted && r.cert.days != null && r.cert.days < 14) add('soon', r)
  }
  return { safe: safe.length, counted: counted.length, asks }
}
// The result in a sentence (the job's text: what a notification says).
const reportLine = (r) => (r.counted ? `${r.safe} of ${r.counted} address${r.counted === 1 ? '' : 'es'} of ${r.target} take quantum-safe key exchange.` : `Nothing at ${r.target} could be checked.`)
