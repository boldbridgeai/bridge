// The first two messages of a TLS handshake, as bytes, for Post-Quantum Check (security.js): a
// ClientHello made here, and what the server says back, read only up to its ServerHello (or its
// HelloRetryRequest, or an alert). Then the connection is dropped: nothing is encrypted, nothing is
// sent after it. It's how a server is asked which key exchange and which TLS versions it takes, the
// same way on every computer, whatever TLS this one's Node.js has (OpenSSL 3.0 offers no
// post-quantum group at all; Electron's BoringSSL offers X25519MLKEM768 alone, and neither offers
// TLS 1.0 and 1.1 as an old browser did).
//   hybrids(name): TLS 1.3 offering only the post-quantum hybrids (X25519MLKEM768, SecP256r1MLKEM768,
//     SecP384r1MLKEM1024: draft-ietf-tls-ecdhe-mlkem), with a key share for X25519MLKEM768. A server
//     that takes only another of them asks for it (a HelloRetryRequest naming it); one that takes
//     none refuses (an alert, or it closes).
//   legacy(name, version): TLS 1.0 (0x0301) or 1.1 (0x0302), with the cipher suites browsers offered
//     then. A server that still takes it answers in that version.
//   answer(bytes): what came back so far: { done: false } (wait for more), or { done: true } with
//     hello: { version, group, retry, cipher }, alert: its number, or bad: it isn't TLS.
import crypto from 'node:crypto'
import net from 'node:net'

// Key exchange groups by their TLS numbers (IANA's TLS Supported Groups), as people know them.
export const GROUPS = {
  0x11ec: 'X25519MLKEM768', 0x11eb: 'SecP256r1MLKEM768', 0x11ed: 'SecP384r1MLKEM1024',
  0x6399: 'X25519Kyber768Draft00', 0x639a: 'SecP256r1Kyber768Draft00',
  0x001d: 'X25519', 0x001e: 'X448', 0x0017: 'P-256', 0x0018: 'P-384', 0x0019: 'P-521',
  0x0100: 'ffdhe2048', 0x0101: 'ffdhe3072', 0x0102: 'ffdhe4096',
}
// The post-quantum hybrids: classical ECDH and ML-KEM together (FIPS 203), each as strong as the
// stronger of the two. Kyber's drafts came before ML-KEM was a standard, and aren't counted.
export const HYBRIDS = [0x11ec, 0x11eb, 0x11ed]
export const VERSIONS = { 0x0301: 'TLS 1.0', 0x0302: 'TLS 1.1', 0x0303: 'TLS 1.2', 0x0304: 'TLS 1.3' }
// A HelloRetryRequest is a ServerHello with this as its random (RFC 8446 4.1.3).
const RETRY = Buffer.from('cf21ad74e59a6111be1d8c021e65b891c2a211167abb8c5e079e09e2c8a8339c', 'hex')

const u8 = (n) => Buffer.from([n & 0xff])
const u16 = (n) => Buffer.from([(n >> 8) & 0xff, n & 0xff])
const u24 = (n) => Buffer.from([(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff])
const vec8 = (b) => Buffer.concat([u8(b.length), b])
const vec16 = (b) => Buffer.concat([u16(b.length), b])
const ext = (type, data) => Buffer.concat([u16(type), vec16(data)])
// The name the server is asked for (SNI): a name only, never an address (RFC 6066 3).
const sni = (name) => (name && !net.isIP(name) ? [ext(0x0000, vec16(Buffer.concat([u8(0), vec16(Buffer.from(name, 'ascii'))])))] : [])
// What signatures it can check: as browsers list them.
const SIGS = [0x0403, 0x0804, 0x0401, 0x0503, 0x0805, 0x0501, 0x0806, 0x0601, 0x0807]

function clientHello({ version, record, suites, exts, session }) {
  const body = Buffer.concat([u16(version), crypto.randomBytes(32), vec8(session ? crypto.randomBytes(32) : Buffer.alloc(0)), vec16(Buffer.concat(suites.map(u16))), vec8(u8(0)), vec16(Buffer.concat(exts))])
  const hs = Buffer.concat([u8(1), u24(body.length), body])
  return Buffer.concat([u8(22), u16(record), u16(hs.length), hs])
}

// An ML-KEM encapsulation key (FIPS 203 7.2: ByteEncode12 of k polynomials of 256 numbers, each
// under q = 3329, then 32 bytes of seed), its numbers picked at random. A server can't tell it from
// a real key (a real one's numbers look random too) and takes it, as its only check is that each
// number is under q. No key to open what comes back is needed, as nothing that comes back is opened.
const Q = 3329
export function mlkemKey(k = 3) {
  const n = 256 * k
  const at = new Uint16Array(n)
  for (let i = 0; i < n;) {
    const b = crypto.randomBytes(2 * (n - i) + 64)
    for (let j = 0; j + 1 < b.length && i < n; j += 2) { const v = (b[j] | (b[j + 1] << 8)) & 0xfff; if (v < Q) at[i++] = v }
  }
  const out = Buffer.alloc(384 * k + 32)
  for (let j = 0; j < n; j += 2) {
    const a = at[j], b = at[j + 1], o = (j / 2) * 3
    out[o] = a & 0xff
    out[o + 1] = (a >> 8) | ((b & 0xf) << 4)
    out[o + 2] = b >> 4
  }
  crypto.randomFillSync(out, 384 * k, 32)
  return out
}
// X25519's half: a real public key where this Node.js makes them, else 32 random bytes (any is one).
function x25519() {
  try { return crypto.generateKeyPairSync('x25519').publicKey.export({ format: 'der', type: 'spki' }).subarray(-32) } catch { return crypto.randomBytes(32) }
}

// TLS 1.3, only the hybrids. web: as a browser asks a website (ALPN h2 and http/1.1).
export function hybrids(name, { web = false } = {}) {
  const share = Buffer.concat([mlkemKey(3), x25519()]) // X25519MLKEM768: ML-KEM-768's key, then X25519's
  return clientHello({
    version: 0x0303, record: 0x0301, session: true, suites: [0x1301, 0x1302, 0x1303],
    exts: [
      ...sni(name),
      ext(0x000a, vec16(Buffer.concat(HYBRIDS.map(u16)))), // supported_groups
      ext(0x000d, vec16(Buffer.concat(SIGS.map(u16)))), // signature_algorithms
      ext(0x002b, vec8(u16(0x0304))), // supported_versions: TLS 1.3
      ext(0x002d, vec8(u8(1))), // psk_key_exchange_modes: psk_dhe_ke
      ext(0x0033, vec16(Buffer.concat([u16(0x11ec), vec16(share)]))), // key_share
      ...(web ? [ext(0x0010, vec16(Buffer.concat([vec8(Buffer.from('h2')), vec8(Buffer.from('http/1.1'))])))] : []),
    ],
  })
}

// TLS 1.0 or 1.1, as browsers offered them: ECDHE, DHE and RSA with AES or 3DES in CBC, and the
// renegotiation signal (RFC 5746).
export function legacy(name, version) {
  return clientHello({
    version, record: 0x0301, session: false,
    suites: [0xc009, 0xc013, 0xc00a, 0xc014, 0x0033, 0x0039, 0x002f, 0x0035, 0x000a, 0x00ff],
    exts: [
      ...sni(name),
      ext(0x000a, vec16(Buffer.concat([0x001d, 0x0017, 0x0018].map(u16)))), // supported_groups
      ext(0x000b, vec8(u8(0))), // ec_point_formats: uncompressed
    ],
  })
}

// What came back, read only as far as the ServerHello. Records are at most 2^14 bytes and a little
// (RFC 8446 5.2); a hello longer than 64 KB, or anything but an alert or a handshake first, isn't TLS.
// It's read again as each piece comes, so it's read in one pass: the handshake's pieces joined only
// once there's enough of them. An empty handshake record (RFC 8446 5.1: never sent) or a hello in
// more than RECORDS of them is a server dripping bytes to hold the check up, and isn't TLS either.
export const MOST = 64 * 1024
export const RECORDS = 16
export function answer(buf) {
  let off = 0
  let records = 0
  let have = 0
  let need = null // the hello's whole length, once its header has come
  const parts = []
  while (off + 5 <= buf.length) {
    const type = buf[off]
    const len = buf.readUInt16BE(off + 3)
    if (len > 18432 || (type !== 21 && type !== 22)) return { done: true, bad: true }
    if (off + 5 + len > buf.length) break
    const frag = buf.subarray(off + 5, off + 5 + len)
    off += 5 + len
    if (type === 21) return { done: true, alert: frag.length >= 2 ? frag[1] : 0 }
    if (!len || ++records > RECORDS) return { done: true, bad: true }
    parts.push(frag)
    have += len
    if (need == null && have >= 4) {
      const h = parts.length === 1 ? frag : Buffer.concat(parts, 4)
      if (h[0] !== 2) return { done: true, bad: true } // not a ServerHello
      need = 4 + h.readUIntBE(1, 3)
      if (need > MOST + 4) return { done: true, bad: true }
    }
    if (need != null && have >= need) return { done: true, ...serverHello(Buffer.concat(parts, have).subarray(4, need)) }
  }
  if (buf.length > 0 && buf[0] !== 21 && buf[0] !== 22) return { done: true, bad: true }
  return buf.length > MOST ? { done: true, bad: true } : { done: false }
}

// A ServerHello's version (supported_versions, else its own), the group it picked (key_share: in a
// HelloRetryRequest, the one it asks for), and its cipher suite. Every length checked against what's
// there: one that doesn't fit isn't TLS.
function serverHello(b) {
  if (b.length < 38) return { bad: true }
  let o = 34
  const legacyVersion = b.readUInt16BE(0)
  const retry = b.subarray(2, 34).equals(RETRY)
  o += 1 + b[o]
  if (o + 3 > b.length) return { bad: true }
  const cipher = b.readUInt16BE(o)
  o += 3
  let version = legacyVersion
  let group = null
  if (o + 2 <= b.length) {
    const end = o + 2 + b.readUInt16BE(o)
    if (end > b.length) return { bad: true }
    o += 2
    while (o + 4 <= end) {
      const t = b.readUInt16BE(o)
      const l = b.readUInt16BE(o + 2)
      o += 4
      if (o + l > end) return { bad: true }
      const d = b.subarray(o, o + l)
      o += l
      if (t === 0x002b && l >= 2) version = d.readUInt16BE(0)
      if (t === 0x0033 && l >= 2) group = d.readUInt16BE(0)
    }
  }
  return { hello: { version, group, retry, cipher } }
}
