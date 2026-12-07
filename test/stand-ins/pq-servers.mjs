// Stand-ins for the servers Post-Quantum Check reaches (server/tools/security.js), on this computer
// only, each on a port of its own: a website, a mail server (STARTTLS, or none) and an SSH server,
// each as it's told to be, and one that takes a connection and never answers.
//   tls({ hybrid, old, max, cert }): a TLS server. Bridge AI's own ClientHello offering only the
//     hybrids gets a ServerHello picking `hybrid` (X25519MLKEM768), or a HelloRetryRequest for it when
//     it isn't the one with a key share (SecP256r1MLKEM768), or a handshake_failure alert (none). One
//     for TLS 1.0 or 1.1 gets a ServerHello in that version when `old` has it, else protocol_version.
//     Anything else (Node.js's own handshake) is finished by a real TLS server, up to `max`
//     ('TLSv1.3'; 'TLSv1.1': refused, as a server with old TLS alone), with the certificate `cert`:
//     good (from the test's own authority, for example.test and its names), expired, self (signed by
//     itself) or other (for another name). This computer's Node.js has no ML-KEM to finish a hybrid
//     handshake with (OpenSSL 3.0), so the hybrids are only ever answered, never finished.
//   smtp({ starttls, ...tls }): a mail server's greeting and EHLO, offering STARTTLS or not; after
//     STARTTLS, the TLS server above.
//   ssh({ kex, software, together }): an identification line, then a KEXINIT offering kex (together:
//     both in one write).
//   silent(): takes the connection and never answers. closed(): a port nothing listens on.
//   Servers out to hold a check up: drip({ empty }) turns Node.js's own handshake away, then answers
//   Bridge AI's ClientHello with a ServerHello's header and the rest a byte a record (or empty
//   records), a few hundred at a time; slowSmtp({ wait }) answers each step of STARTTLS just before
//   the check's time for it, then never starts TLS.
// hits: each connection, as { port, kind } (hybrids, old, tls, smtp, ssh, silent), to say what was
// reached and how often; one that isn't TLS at all is kind other (another suite's server, say,
// asking a port on this computer for a web page: checked() leaves those out). ca: the test's authority's certificate, as a file, to trust.
import net from 'node:net'
import tls from 'node:tls'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { Duplex } from 'node:stream'

// ---------- Certificates, made here (no private key is kept in the repo) ----------
// DER, as much of it as an X.509 certificate needs (RFC 5280).
const len = (n) => (n < 128 ? Buffer.from([n]) : n < 256 ? Buffer.from([0x81, n]) : Buffer.from([0x82, n >> 8, n & 255]))
const tlv = (tag, ...parts) => { const b = Buffer.concat(parts); return Buffer.concat([Buffer.from([tag]), len(b.length), b]) }
const seq = (...p) => tlv(0x30, ...p)
const oid = (s) => { const n = s.split('.').map(Number); const out = [40 * n[0] + n[1]]; for (const v of n.slice(2)) { const b = []; let x = v; do { b.unshift(x & 127); x = Math.floor(x / 128) } while (x); out.push(...b.map((y, i) => (i < b.length - 1 ? y | 128 : y))) } return tlv(0x06, Buffer.from(out)) }
const int = (b) => tlv(0x02, b[0] & 0x80 ? Buffer.concat([Buffer.from([0]), b]) : b)
const utf8 = (s) => tlv(0x0c, Buffer.from(s))
const time = (d) => { const s = d.toISOString().replace(/[-:T]/g, '').slice(0, 14) + 'Z'; return d.getUTCFullYear() < 2050 ? tlv(0x17, Buffer.from(s.slice(2))) : tlv(0x18, Buffer.from(s)) }
const name = (cn, o) => seq(tlv(0x31, seq(oid('2.5.4.10'), utf8(o))), tlv(0x31, seq(oid('2.5.4.3'), utf8(cn))))
const extn = (id, critical, value) => seq(oid(id), ...(critical ? [tlv(0x01, Buffer.from([0xff]))] : []), tlv(0x04, value))
const ECDSA_SHA256 = seq(oid('1.2.840.10045.4.3.2'))
// A certificate for `pub`, signed with `signer` (its issuer's key): ca (it signs others) or names.
function certificate({ pub, signer, subject, issuer, from, until, ca = false, names = [] }) {
  const exts = ca
    ? [extn('2.5.29.19', true, seq(tlv(0x01, Buffer.from([0xff])))), extn('2.5.29.15', true, tlv(0x03, Buffer.from([0x01, 0x06])))]
    : [extn('2.5.29.15', true, tlv(0x03, Buffer.from([0x07, 0x80]))), extn('2.5.29.37', false, seq(oid('1.3.6.1.5.5.7.3.1'))), extn('2.5.29.17', false, seq(...names.map((n) => tlv(0x82, Buffer.from(n)))))]
  // (A serial's first byte from 1 to 127: DER's minimal form, positive, which OpenSSL insists on.)
  const serial = crypto.randomBytes(12)
  serial[0] = (serial[0] & 0x7f) | 0x01
  const tbs = seq(tlv(0xa0, int(Buffer.from([2]))), int(serial), ECDSA_SHA256, name(...issuer), seq(time(from), time(until)), name(...subject), pub.export({ type: 'spki', format: 'der' }), tlv(0xa3, seq(...exts)))
  const sig = crypto.sign('sha256', tbs, signer)
  const der = seq(tbs, ECDSA_SHA256, tlv(0x03, Buffer.concat([Buffer.from([0]), sig])))
  return `-----BEGIN CERTIFICATE-----\n${der.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`
}
const DAY = 864e5
const pem = (k) => k.export({ type: 'pkcs8', format: 'pem' })
export function makeCerts(names = ['example.test', '*.example.test']) {
  const ca = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const caSubject = ['Bridge AI Test Authority', 'Bridge AI Tests']
  const caCert = certificate({ pub: ca.publicKey, signer: ca.privateKey, subject: caSubject, issuer: caSubject, from: new Date(Date.now() - DAY), until: new Date(Date.now() + 3650 * DAY), ca: true })
  const leaf = (kind) => {
    const k = kind === 'rsa' ? crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }) : crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' })
    const self = kind === 'self'
    const subject = [kind === 'other' ? 'other.test' : names[0], 'Example Stand-in']
    const cert = certificate({
      pub: k.publicKey, signer: self ? k.privateKey : ca.privateKey, subject, issuer: self ? subject : caSubject,
      from: new Date(Date.now() - (kind === 'expired' ? 400 : 1) * DAY), until: new Date(Date.now() + (kind === 'expired' ? -10 : kind === 'soon' ? 5.5 : 90) * DAY),
      names: kind === 'other' ? ['other.test'] : names,
    })
    return { key: pem(k.privateKey), cert }
  }
  return { ca: caCert, leaf }
}

// ---------- A ClientHello, as far as a stand-in needs it ----------
const HYBRID = { X25519MLKEM768: 0x11ec, SecP256r1MLKEM768: 0x11eb, SecP384r1MLKEM1024: 0x11ed }
const SHARE = { 0x11ec: 1088 + 32, 0x11eb: 65 + 1088, 0x11ed: 97 + 1568 }
export function readHello(buf) {
  if (buf.length < 9 || buf[0] !== 22 || buf[5] !== 1) return null
  const n = buf.readUIntBE(6, 3)
  if (buf.length < 9 + n) return { more: true }
  const b = buf.subarray(9, 9 + n)
  let o = 34
  const legacy = b.readUInt16BE(0)
  const session = b.subarray(o + 1, o + 1 + b[o]); o += 1 + b[o]
  o += 2 + b.readUInt16BE(o)
  o += 1 + b[o]
  const out = { legacy, session, versions: [], groups: [], shares: [], name: null }
  const end = o + 2 + b.readUInt16BE(o)
  o += 2
  while (o + 4 <= end) {
    const t = b.readUInt16BE(o), l = b.readUInt16BE(o + 2), d = b.subarray(o + 4, o + 4 + l)
    o += 4 + l
    if (t === 0x000a) for (let i = 2; i + 1 < d.length; i += 2) out.groups.push(d.readUInt16BE(i))
    if (t === 0x002b) for (let i = 1; i + 1 < d.length; i += 2) out.versions.push(d.readUInt16BE(i))
    if (t === 0x0033) for (let i = 2; i + 3 < d.length;) { out.shares.push(d.readUInt16BE(i)); i += 4 + d.readUInt16BE(i + 2) }
    if (t === 0x0000 && d.length > 5) out.name = d.subarray(5, 5 + d.readUInt16BE(3)).toString()
  }
  return out
}
const u16 = (n) => Buffer.from([n >> 8, n & 255])
const u24 = (n) => Buffer.from([n >> 16, (n >> 8) & 255, n & 255])
const vec = (b, w = 2) => Buffer.concat([w === 1 ? Buffer.from([b.length]) : u16(b.length), b])
const ext = (t, d) => Buffer.concat([u16(t), vec(d)])
const RETRY = Buffer.from('cf21ad74e59a6111be1d8c021e65b891c2a211167abb8c5e079e09e2c8a8339c', 'hex')
export function serverHello({ version, group = null, retry = false, session = Buffer.alloc(0) }) {
  const exts = version === 0x0304
    ? Buffer.concat([ext(0x002b, u16(0x0304)), ext(0x0033, retry ? u16(group) : Buffer.concat([u16(group), vec(crypto.randomBytes(SHARE[group] || 32))]))])
    : ext(0xff01, Buffer.from([0]))
  const body = Buffer.concat([u16(version === 0x0304 ? 0x0303 : version), retry ? RETRY : crypto.randomBytes(32), vec(session, 1), u16(version === 0x0304 ? 0x1301 : 0xc013), Buffer.from([0]), vec(exts)])
  const hs = Buffer.concat([Buffer.from([2]), u24(body.length), body])
  return Buffer.concat([Buffer.from([22]), u16(version === 0x0304 ? 0x0303 : version), u16(hs.length), hs])
}
export const alert = (desc) => Buffer.from([21, 3, 3, 0, 2, 2, desc])
// A connection whose first bytes were read already, as a stream that gives them again: Node.js's TLS
// server reads a real socket's own handle, past anything put back on it.
function again(sock, first) {
  const d = new Duplex({
    read() {},
    write(chunk, enc, cb) { if (sock.destroyed) return cb(); sock.write(chunk, cb) },
    final(cb) { sock.end(); cb() },
    destroy(err, cb) { sock.destroy(); cb(err) },
  })
  d.push(first)
  sock.on('data', (x) => d.push(x))
  sock.on('end', () => d.push(null))
  sock.on('close', () => d.destroy())
  return d
}
const OLD = { 0x0301: 'TLS 1.0', 0x0302: 'TLS 1.1' }

export async function startPq(dir) {
  fs.mkdirSync(dir, { recursive: true })
  const certs = makeCerts()
  const ca = path.join(dir, 'pq-ca.pem')
  fs.writeFileSync(ca, certs.ca)
  const leaves = {}
  const leafOf = (kind = 'good') => (leaves[kind] ||= certs.leaf(kind))
  const servers = []
  const hits = []
  const listen = (srv) => new Promise((ok) => { srv.listen(0, '127.0.0.1', () => { servers.push(srv); ok(srv.address().port) }) })

  // A TLS connection as spec says: Bridge AI's own hellos answered, the rest finished for real.
  const secureFor = (spec) => {
    const l = leafOf(spec.cert || 'good')
    const s = tls.createServer({ key: l.key, cert: l.cert, minVersion: 'TLSv1.2', maxVersion: spec.max === 'TLSv1.2' ? 'TLSv1.2' : 'TLSv1.3', ecdhCurve: 'X25519:P-256' }, (x) => { x.on('error', () => {}); x.end() })
    s.on('tlsClientError', () => {})
    return s
  }
  const answerTls = (sock, spec, secure, port) => {
    let buf = Buffer.alloc(0)
    const on = (d) => {
      buf = Buffer.concat([buf, d])
      const h = readHello(buf)
      if (h?.more) return
      sock.removeListener('data', on)
      if (!h) { hits.push({ port, kind: 'other' }); return sock.destroy() }
      if (h.groups.length && h.groups.every((g) => Object.values(HYBRID).includes(g))) {
        hits.push({ port, kind: 'hybrids', name: h.name })
        const g = HYBRID[spec.hybrid]
        return sock.end(g ? serverHello({ version: 0x0304, group: g, retry: !h.shares.includes(g), session: h.session }) : alert(40))
      }
      if (!h.versions.length && OLD[h.legacy]) {
        hits.push({ port, kind: 'old', version: OLD[h.legacy] })
        return sock.end((spec.old || []).includes(OLD[h.legacy]) ? serverHello({ version: h.legacy }) : alert(70))
      }
      hits.push({ port, kind: 'tls', name: h.name })
      if (spec.max === 'TLSv1.1') return sock.end(alert(70))
      secure.emit('connection', again(sock, buf))
    }
    sock.on('data', on)
  }

  const api = {
    ca, hits, leafOf,
    // The connections a check made, from the n-th on: none of another program's.
    checked: (from = 0) => hits.slice(from).filter((h) => h.kind !== 'other'),
    async tls(spec = {}) {
      const secure = secureFor(spec)
      const srv = net.createServer((sock) => { sock.on('error', () => {}); answerTls(sock, spec, secure, srv.address().port) })
      return listen(srv)
    },
    async smtp(spec = {}) {
      const secure = secureFor(spec)
      const srv = net.createServer((sock) => {
        const port = srv.address().port
        hits.push({ port, kind: 'smtp' })
        sock.on('error', () => {})
        sock.write('220 mx.example.test ESMTP stand-in\r\n')
        let buf = ''
        const on = (d) => {
          buf += d.toString('latin1')
          for (let at = buf.indexOf('\r\n'); at >= 0; at = buf.indexOf('\r\n')) {
            const line = buf.slice(0, at)
            buf = buf.slice(at + 2)
            if (/^EHLO /i.test(line)) sock.write(`250-mx.example.test\r\n250-PIPELINING\r\n${spec.starttls === false ? '' : '250-STARTTLS\r\n'}250 8BITMIME\r\n`)
            else if (/^STARTTLS$/i.test(line) && spec.starttls !== false) { sock.removeListener('data', on); sock.write('220 2.0.0 Ready to start TLS\r\n'); return answerTls(sock, spec, secure, port) } else if (/^QUIT$/i.test(line)) return sock.end('221 2.0.0 Bye\r\n')
            else sock.write('502 5.5.2 Not here\r\n')
          }
        }
        sock.on('data', on)
      })
      return listen(srv)
    },
    async ssh({ kex = ['curve25519-sha256', 'ecdh-sha2-nistp256'], software = 'OpenSSH_9.6', together = false } = {}) {
      const lists = [kex.join(','), 'ssh-ed25519,rsa-sha2-512', 'aes128-gcm@openssh.com', 'aes128-gcm@openssh.com', 'hmac-sha2-256', 'hmac-sha2-256', 'none', 'none', '', ''] // private-ok: SSH ciphers' names (OpenSSH's own), not an address
      const payload = Buffer.concat([Buffer.from([20]), crypto.randomBytes(16), ...lists.map((x) => { const b = Buffer.from(x); const n = Buffer.alloc(4); n.writeUInt32BE(b.length); return Buffer.concat([n, b]) }), Buffer.from([0, 0, 0, 0, 0])])
      const pad = 8 - ((payload.length + 5) % 8) + 4
      const packet = Buffer.concat([Buffer.alloc(4), Buffer.from([pad]), payload, crypto.randomBytes(pad)])
      packet.writeUInt32BE(packet.length - 4)
      const srv = net.createServer((sock) => {
        hits.push({ port: srv.address().port, kind: 'ssh' })
        sock.on('error', () => {})
        const id = Buffer.from(`SSH-2.0-${software}\r\n`)
        if (together) return sock.write(Buffer.concat([id, packet]))
        sock.write(id)
        let got = ''
        const on = (d) => { got += d.toString('latin1'); if (got.includes('\n')) { sock.removeListener('data', on); sock.write(packet) } }
        sock.on('data', on)
      })
      return listen(srv)
    },
    async drip({ empty = false, records = 10900 } = {}) {
      let conns = 0
      const srv = net.createServer((sock) => {
        const port = srv.address().port
        sock.on('error', () => {})
        if (conns++ === 0) { hits.push({ port, kind: 'tls' }); return sock.destroy() }
        hits.push({ port, kind: 'drip' })
        let sent = 0
        let tm = null
        sock.once('data', () => {
          if (!empty) sock.write(Buffer.from([22, 3, 3, 0, 4, 2, 0x01, 0x00, 0x00])) // a ServerHello of 65,536 bytes, to come
          tm = setInterval(() => {
            if (sock.destroyed || sent >= records) return clearInterval(tm)
            const n = Math.min(200, records - sent)
            sent += n
            sock.write(Buffer.concat(Array.from({ length: n }, () => Buffer.from(empty ? [22, 3, 3, 0, 0] : [22, 3, 3, 0, 1, 0x41]))))
          }, 5)
        })
        sock.on('close', () => clearInterval(tm))
      })
      return listen(srv)
    },
    async slowSmtp({ wait = 1000 } = {}) {
      const srv = net.createServer((sock) => {
        hits.push({ port: srv.address().port, kind: 'smtp' })
        sock.on('error', () => {})
        const later = (line) => setTimeout(() => { if (!sock.destroyed) sock.write(line) }, wait)
        later('220 slow.example.test ESMTP stand-in\r\n')
        let buf = ''
        sock.on('data', (d) => {
          buf += d.toString('latin1')
          for (let at = buf.indexOf('\r\n'); at >= 0; at = buf.indexOf('\r\n')) {
            const line = buf.slice(0, at)
            buf = buf.slice(at + 2)
            if (/^EHLO /i.test(line)) later('250-slow.example.test\r\n250 STARTTLS\r\n')
            else if (/^STARTTLS$/i.test(line)) later('220 2.0.0 Ready to start TLS\r\n')
          }
        })
      })
      return listen(srv)
    },
    async silent() {
      const srv = net.createServer((sock) => { hits.push({ port: srv.address().port, kind: 'silent' }); sock.on('error', () => {}) })
      return listen(srv)
    },
    async closed() {
      const srv = net.createServer()
      const port = await new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok(srv.address().port)))
      await new Promise((ok) => srv.close(ok))
      return port
    },
    stop() { for (const s of servers) { try { s.close() } catch { /* gone */ } } },
  }
  return api
}
