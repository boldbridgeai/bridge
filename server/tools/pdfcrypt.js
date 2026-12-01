// A PDF's password, put on and taken off (Add Password and Remove Password, server/tools/pdf.js), with
// the PDF standard's own security handler and nothing but Node's crypto and pdf-lib:
//   lock(doc, password): a copy that asks for the password to open, AES-256 (revision 6, ISO
//   32000-2), with every right given to whoever has it (one password for opening and for rights).
//   unlock(bytes, password): a copy without it, from any revision readers make: RC4 40 and 128 bits
//   (2 and 3), AES-128 (4) and AES-256 (5 and 6); the password that opens it, or its owner's. A PDF
//   that opens with no password but holds back printing or copying is unlocked with none.
// Every string and stream of every object is encrypted or decrypted, but the encryption dictionary,
// the file's ID and a signature's contents, as the standard says. A PDF's object streams are read only
// once they're decrypted (pdf-lib would read them as it parses, encrypted: see below).
import crypto from 'node:crypto'
import {
  PDFDocument, PDFParser, PDFObjectStreamParser, PDFRawStream, PDFDict, PDFArray, PDFName, PDFString, PDFHexString,
  PDFNumber, PDFBool, PDFHeader, PDFRef, decodePDFRawStream,
} from 'pdf-lib'

export class WrongPassword extends Error {}
const PAD = Buffer.from('28BF4E5E4E758A4164004E56FFFA01082E2E00B6D0683E802F0CA9FE6453697A', 'hex')
const hash = (alg, ...parts) => crypto.createHash(alg).update(Buffer.concat(parts.map((p) => Buffer.from(p)))).digest()
const bytes = (s) => Buffer.from(s.asBytes ? s.asBytes() : [])

function rc4(key, data) {
  const s = new Uint8Array(256)
  for (let i = 0; i < 256; i++) s[i] = i
  for (let i = 0, j = 0; i < 256; i++) { j = (j + s[i] + key[i % key.length]) & 255; [s[i], s[j]] = [s[j], s[i]] }
  const out = Buffer.alloc(data.length)
  for (let k = 0, i = 0, j = 0; k < data.length; k++) {
    i = (i + 1) & 255; j = (j + s[i]) & 255; [s[i], s[j]] = [s[j], s[i]]
    out[k] = data[k] ^ s[(s[i] + s[j]) & 255]
  }
  return out
}
function aesOpen(key, data) {
  const d = Buffer.from(data)
  if (d.length < 32) return Buffer.alloc(0)
  const iv = d.subarray(0, 16)
  const body = d.subarray(16, 16 + Math.floor((d.length - 16) / 16) * 16)
  const run = (pad) => { const c = crypto.createDecipheriv(`aes-${key.length * 8}-cbc`, key, iv); c.setAutoPadding(pad); return Buffer.concat([c.update(body), c.final()]) }
  try { return run(true) } catch { return run(false) } // (a writer's own padding, now and then wrong)
}
function aesSeal(key, data) {
  const iv = crypto.randomBytes(16)
  const c = crypto.createCipheriv(`aes-${key.length * 8}-cbc`, key, iv)
  return Buffer.concat([iv, c.update(Buffer.from(data)), c.final()])
}
const aesRaw = (mode, key, data, decrypt = false) => {
  const c = (decrypt ? crypto.createDecipheriv : crypto.createCipheriv)(mode, key, mode.endsWith('ecb') ? null : Buffer.alloc(16))
  c.setAutoPadding(false)
  return Buffer.concat([c.update(data), c.final()])
}

// ISO 32000-2's hash for revision 6 (algorithm 2.B); revision 5's is plain SHA-256.
function hash6(pw, salt, udata = Buffer.alloc(0)) {
  let k = hash('sha256', pw, salt, udata)
  let e = Buffer.from([0])
  for (let i = 0; i < 64 || e[e.length - 1] > i - 32; i++) {
    const one = Buffer.concat([pw, k, udata])
    const c = crypto.createCipheriv('aes-128-cbc', k.subarray(0, 16), k.subarray(16, 32))
    c.setAutoPadding(false)
    e = Buffer.concat([c.update(Buffer.concat(Array(64).fill(one))), c.final()])
    let sum = 0
    for (let j = 0; j < 16; j++) sum += e[j]
    k = hash(['sha256', 'sha384', 'sha512'][sum % 3], e)
  }
  return k.subarray(0, 32)
}
// A password as revision 5 and 6 take it (UTF-8, at most 127 bytes); before them, as Latin-1.
const pw56 = (pw) => Buffer.from(String(pw || '').normalize('NFKC'), 'utf8').subarray(0, 127)
const pwOld = (pw) => Buffer.from([...String(pw || '')].map((c) => (c.charCodeAt(0) < 256 ? c.charCodeAt(0) : 63)))
const padded = (p) => Buffer.concat([p, PAD]).subarray(0, 32)

// ---------- The handler of a PDF that has a password ----------
// From its encryption dictionary and the file's first ID: the key the password gives, and how each
// string and stream is opened. Throws WrongPassword when it's neither the user's nor the owner's.
function opener(enc, id0, password) {
  const num = (k, d = 0) => { const v = enc.lookup(PDFName.of(k)); return v instanceof PDFNumber ? v.asNumber() : d }
  const str = (k) => { const v = enc.lookup(PDFName.of(k)); return v ? bytes(v) : Buffer.alloc(0) }
  const filter = enc.lookup(PDFName.of('Filter'))
  if (filter !== PDFName.of('Standard')) throw new Error('It\'s locked a way Bridge AI can\'t open: a certificate or a plug-in, not a password.')
  const V = num('V'), R = num('R'), P = num('P') | 0
  const meta = enc.lookup(PDFName.of('EncryptMetadata'))
  const encMeta = !(meta instanceof PDFBool) || meta.asBoolean()
  const O = str('O'), U = str('U')
  // How strings and streams are encrypted: RC4, AES-128 or AES-256 (V 4 and 5 name it in a crypt filter).
  let method = V >= 4 ? null : 'rc4'
  const cfm = (name) => {
    if (!name || name === PDFName.of('Identity')) return 'none'
    const cf = enc.lookup(PDFName.of('CF'))?.lookup?.(name)
    const m = cf?.lookup?.(PDFName.of('CFM'))
    return m === PDFName.of('AESV3') ? 'aes256' : m === PDFName.of('AESV2') ? 'aes128' : m === PDFName.of('V2') ? 'rc4' : m === PDFName.of('None') ? 'none' : 'rc4'
  }
  const stmMethod = method || cfm(enc.lookup(PDFName.of('StmF')))
  const strMethod = method || cfm(enc.lookup(PDFName.of('StrF')))
  let key
  if (R >= 5) {
    const p = pw56(password)
    const h = R === 6 ? hash6 : (a, b, c = Buffer.alloc(0)) => hash('sha256', a, b, c)
    const u48 = U.subarray(0, 48)
    if (h(p, U.subarray(32, 40)).equals(U.subarray(0, 32))) key = aesRaw('aes-256-cbc', h(p, U.subarray(40, 48)), str('UE'), true)
    else if (h(p, O.subarray(32, 40), u48).equals(O.subarray(0, 32))) key = aesRaw('aes-256-cbc', h(p, O.subarray(40, 48), u48), str('OE'), true)
    else throw new WrongPassword()
  } else {
    const n = R === 2 ? 5 : Math.max(5, Math.min(16, num('Length', 40) / 8))
    const keyFor = (userPw) => {
      const pb = Buffer.alloc(4)
      pb.writeInt32LE(P)
      let k = hash('md5', padded(userPw), O, pb, id0, R >= 4 && !encMeta ? Buffer.from([255, 255, 255, 255]) : Buffer.alloc(0))
      if (R >= 3) for (let i = 0; i < 50; i++) k = hash('md5', k.subarray(0, n))
      return k.subarray(0, n)
    }
    const isUser = (k) => {
      if (R === 2) return rc4(k, PAD).equals(U.subarray(0, 32))
      let x = rc4(k, hash('md5', PAD, id0))
      for (let i = 1; i <= 19; i++) x = rc4(Buffer.from(k.map((b) => b ^ i)), x)
      return x.equals(U.subarray(0, 16))
    }
    const tryUser = (pwBytes) => { const k = keyFor(pwBytes); return isUser(k) ? k : null }
    key = tryUser(pwOld(password))
    if (!key) {
      // The owner's: the user's password comes out of O with it.
      let ok = hash('md5', padded(pwOld(password)))
      if (R >= 3) for (let i = 0; i < 50; i++) ok = hash('md5', ok)
      ok = ok.subarray(0, n)
      let u = O.subarray(0, 32)
      if (R === 2) u = rc4(ok, u)
      else for (let i = 19; i >= 0; i--) u = rc4(Buffer.from(ok.map((b) => b ^ i)), u)
      key = tryUser(u)
    }
    if (!key) throw new WrongPassword()
  }
  // Each object's own key (before revision 5), from the file's key, its number and generation.
  const objKey = (ref, aes) => {
    const s = Buffer.alloc(5)
    s.writeUIntLE(ref.objectNumber & 0xffffff, 0, 3)
    s.writeUInt16LE(ref.generationNumber & 0xffff, 3)
    return hash('md5', key, s, aes ? Buffer.from('sAlT') : Buffer.alloc(0)).subarray(0, Math.min(key.length + 5, 16))
  }
  const open = (m, data, ref) => (m === 'none' ? Buffer.from(data) : m === 'aes256' ? aesOpen(key, data) : m === 'aes128' ? aesOpen(objKey(ref, true), data) : rc4(objKey(ref, false), data))
  return { stream: (data, ref) => open(stmMethod, data, ref), string: (data, ref) => open(strMethod, data, ref), encMeta }
}

// Every string in an object (its dictionaries and arrays, not through references), changed by fn.
// A signature's contents aren't encrypted (a dictionary with a ByteRange).
function eachString(obj, fn) {
  if (obj instanceof PDFDict) {
    const signed = obj.has(PDFName.of('ByteRange'))
    for (const [k, v] of obj.entries()) {
      if (v instanceof PDFString || v instanceof PDFHexString) { if (!(signed && k === PDFName.of('Contents'))) obj.set(k, PDFHexString.of(Buffer.from(fn(bytes(v))).toString('hex'))) }
      else if (v instanceof PDFDict || v instanceof PDFArray) eachString(v, fn)
    }
  } else if (obj instanceof PDFArray) {
    for (let i = 0; i < obj.size(); i++) {
      const v = obj.get(i)
      if (v instanceof PDFString || v instanceof PDFHexString) obj.set(i, PDFHexString.of(Buffer.from(fn(bytes(v))).toString('hex')))
      else if (v instanceof PDFDict || v instanceof PDFArray) eachString(v, fn)
    }
  }
}
const isMetadata = (s) => s.dict.lookup(PDFName.of('Type')) === PDFName.of('Metadata')

// ---------- Object streams, read once decrypted ----------
// pdf-lib reads an object stream as it parses (and keeps only the objects in it), which in a PDF with
// a password it can't. So it's parsed twice: once to find its encryption dictionary (each object
// stream passed over), then again with the key, each object stream decrypted as it's come to, so
// they're read in the file's order as ever (a later version of an object over an earlier one). Only
// for the parsers made here (by their context).
const holding = new Map() // context -> { last, open?, inStreams? }
const parseStream = PDFObjectStreamParser.forStream
const parseHeader = PDFParser.prototype.parseIndirectObjectHeader
PDFParser.prototype.parseIndirectObjectHeader = function header(...a) {
  const ref = parseHeader.apply(this, a)
  const h = holding.get(this.context)
  if (h) h.last = ref
  return ref
}
PDFObjectStreamParser.forStream = function forStream(raw, ...a) {
  const h = holding.get(raw?.dict?.context)
  if (!h) return parseStream.call(this, raw, ...a)
  if (!h.open) return { parseIntoContext: async () => {} }
  const plain = PDFRawStream.of(raw.dict, new Uint8Array(h.open.stream(raw.contents, h.last)))
  // (What's in it was encrypted with it, not on its own: those objects' strings stay as they are.)
  try {
    const head = Buffer.from(decodePDFRawStream(plain).decode()).subarray(0, plain.dict.lookup(PDFName.of('First'))?.asNumber?.() || 0).toString('latin1').trim().split(/\s+/)
    for (let i = 0; i + 1 < head.length; i += 2) h.inStreams.add(Number(head[i]))
  } catch { /* read as it can be */ }
  return parseStream.call(this, plain, ...a)
}
const parsed = async (input, h) => {
  const parser = PDFParser.forBytesWithOptions(input instanceof Uint8Array ? input : new Uint8Array(input))
  holding.set(parser.context, h)
  try { await parser.parseDocument() } finally { holding.delete(parser.context) }
  return parser.context
}

// A PDF with a password: the copy with none, as bytes. Throws WrongPassword.
export async function unlock(input, password = '') {
  const first = await parsed(input, { last: null })
  const encFirst = first.trailerInfo.Encrypt
  const enc0 = encFirst instanceof PDFRef ? first.lookup(encFirst) : encFirst
  if (!(enc0 instanceof PDFDict)) throw new Error('It has no password.')
  const ids = first.trailerInfo.ID ? first.lookup(first.trailerInfo.ID) : null
  const id0 = ids instanceof PDFArray && ids.size() ? bytes(ids.lookup(0)) : Buffer.alloc(0)
  const o = opener(enc0, id0, password)
  const h = { last: null, open: o, inStreams: new Set() }
  const ctx = await parsed(input, h)
  const encRef = ctx.trailerInfo.Encrypt
  const enc = encRef instanceof PDFRef ? ctx.lookup(encRef) : encRef
  const inStreams = h.inStreams
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (obj === enc || inStreams.has(ref.objectNumber)) continue
    if (obj instanceof PDFRawStream) {
      eachString(obj.dict, (b) => o.string(b, ref))
      if (!(isMetadata(obj) && !o.encMeta) && obj.dict.lookup(PDFName.of('Type')) !== PDFName.of('XRef')) obj.contents = new Uint8Array(o.stream(obj.contents, ref))
    } else eachString(obj, (b) => o.string(b, ref))
  }
  if (encRef instanceof PDFRef) ctx.delete(encRef)
  ctx.trailerInfo.Encrypt = undefined
  const doc = new PDFDocument(ctx, true, false)
  return doc.save({ useObjectStreams: true, updateFieldAppearances: false, addDefaultPage: false })
}

// Whether a PDF has a password (its trailer names an encryption dictionary), from its bytes alone.
export async function locked(input) {
  return !!(await parsed(input, { last: null })).trailerInfo.Encrypt
}

// ---------- Putting one on ----------
// A copy of doc (a PDFDocument without a password) that asks for this one to open: AES-256.
export async function lock(doc, password) {
  const pw = pw56(password)
  // Every object as it's written (no object streams, which would hide strings from this), read back.
  const flat = await PDFDocument.load(await doc.save({ useObjectStreams: false, updateFieldAppearances: false, addDefaultPage: false }), { updateMetadata: false })
  const ctx = flat.context
  const key = crypto.randomBytes(32)
  const salt = () => crypto.randomBytes(8)
  const uv = salt(), uk = salt(), ov = salt(), ok = salt()
  const U = Buffer.concat([hash6(pw, uv), uv, uk])
  const UE = aesRaw('aes-256-cbc', hash6(pw, uk), key)
  const O = Buffer.concat([hash6(pw, ov, U), ov, ok])
  const OE = aesRaw('aes-256-cbc', hash6(pw, ok, U), key)
  const P = -4 // every right, for whoever has the password
  const perms = Buffer.alloc(16)
  perms.writeInt32LE(P, 0)
  perms.writeUInt32LE(0xffffffff, 4)
  perms.write('Tadb', 8, 'latin1')
  crypto.randomBytes(4).copy(perms, 12)
  for (const [, obj] of ctx.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream) {
      eachString(obj.dict, (b) => aesSeal(key, b))
      obj.contents = new Uint8Array(aesSeal(key, obj.contents))
    } else eachString(obj, (b) => aesSeal(key, b))
  }
  const hex = (b) => PDFHexString.of(b.toString('hex'))
  const enc = ctx.obj({
    Filter: 'Standard', V: 5, R: 6, Length: 256, P,
    CF: { StdCF: { AuthEvent: 'DocOpen', CFM: 'AESV3', Length: 32 } }, StmF: 'StdCF', StrF: 'StdCF',
    O: hex(O), U: hex(U), OE: hex(OE), UE: hex(UE), Perms: hex(aesRaw('aes-256-ecb', key, perms)),
  })
  ctx.trailerInfo.Encrypt = ctx.register(enc)
  const id = crypto.randomBytes(16).toString('hex')
  ctx.trailerInfo.ID = ctx.obj([PDFHexString.of(id), PDFHexString.of(id)])
  ctx.header = PDFHeader.forVersion(1, 7)
  return flat.save({ useObjectStreams: false, updateFieldAppearances: false, addDefaultPage: false })
}
