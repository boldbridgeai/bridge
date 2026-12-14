// A zip written to a file as it's made (meetexport.js: meetings exported with everything in them).
// zip.js's zipOf makes a zip whole in memory, fine for a Studio file and never for a meeting's video
// of the screen, so this writes each part straight to the file: from a file on disk, read and written
// a megabyte at a time (a video is never in memory whole), or from bytes made here (a document).
//   Stored or packed: what's packed already (a video, a picture, a sound, a Word file, which is a zip
// itself) is stored as it is, which is as quick as a copy; the rest (Markdown, a PDF) is deflated when
// that makes it smaller.
//   Each part's header goes first, then its bytes, then its CRC (and its sizes, should a file have
// changed size) is written back into that header: the file is ours to write where we like, so there
// are no data descriptors after the bytes, which some readers can't take with a stored part.
//   Past 4 GB (a part, or where one starts) or 65,535 parts, the zip64 fields say what the 32-bit ones
// can't (each part's sizes and place in its extra field, a zip64 end record and its locator), as the
// Finder's Archive Utility, Windows' Explorer, unzip and zip.js read them. ZIP64 (tests, with
// BRIDGE_FIX_DRYRUN): every part and the end written that way, as a zip past 4 GB would be.
//   Names are UTF-8 (flag 11), folders by the "/" in them. Nothing here decides what goes in or what
// it's called: meetexport.js does.
import fs from 'node:fs'
import zlib from 'node:zlib'
import { crc32 as tableCrc } from './zip.js'

const LOC = 0x04034b50, CEN = 0x02014b50, EOCD = 0x06054b50, EOCD64 = 0x06064b50, LOC64 = 0x07064b50
const MAX32 = 0xffffffff
const FORCE64 = !!(process.env.BRIDGE_FIX_DRYRUN && process.env.BRIDGE_TEST_ZIP64)
const CHUNK = 1024 * 1024
// Already packed: stored as they are (a PDF's pages are packed inside it already).
const PACKED = /\.(mp4|m4v|mov|webm|m4a|mp3|aac|ogg|opus|png|jpe?g|gif|webp|heic|docx|xlsx|pptx|pdf|zip|gz)$/i
// Deflated off the main thread (zlib's pool), so a big document doesn't hold the server meanwhile.
const deflate = (buf) => new Promise((ok, no) => zlib.deflateRaw(buf, { level: 6 }, (e, out) => (e ? no(e) : ok(out))))
const crcOf = (buf, c = 0) => (zlib.crc32 ? zlib.crc32(buf, c) : tableCrc(buf)) >>> 0

// A time as a zip keeps it: DOS time and date, in this computer's time.
function dosTime(at = new Date()) {
  const d = at instanceof Date && !Number.isNaN(+at) ? at : new Date()
  const y = Math.min(2107, Math.max(1980, d.getFullYear()))
  return { time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2), date: ((y - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() }
}
const stopped = () => Object.assign(new Error('Stopped'), { name: 'AbortError' })

// A zip at file (made new: never over one that's there). -> { add, addFile, finish, abort, bytes }.
// signal: Cancel, which stops it between megabytes; abort() then closes it and deletes it.
export async function zipTo(file, { signal = null } = {}) {
  const fh = await fs.promises.open(file, 'wx')
  let pos = 0
  let closed = false
  const parts = [] // { name, method, crc, csize, size, at, time, date, z64 }
  const names = new Set()
  const write = async (buf, at = pos) => {
    let off = 0
    while (off < buf.length) {
      const { bytesWritten } = await fh.write(buf, off, buf.length - off, at + off)
      off += bytesWritten
    }
    if (at === pos) pos += buf.length
  }
  const check = () => { if (signal?.aborted) throw stopped(); if (closed) throw new Error('The zip is closed') }

  // A part's header, with its sizes as known now (zip64 when they, or where it starts, need it).
  const header = (p) => {
    const name = Buffer.from(p.name, 'utf8')
    const extra = p.z64 ? Buffer.alloc(20) : Buffer.alloc(0)
    if (p.z64) { extra.writeUInt16LE(1, 0); extra.writeUInt16LE(16, 2); extra.writeBigUInt64LE(BigInt(p.size), 4); extra.writeBigUInt64LE(BigInt(p.csize), 12) }
    const h = Buffer.alloc(30)
    h.writeUInt32LE(LOC, 0); h.writeUInt16LE(p.z64 ? 45 : 20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(p.method, 8)
    h.writeUInt16LE(p.time, 10); h.writeUInt16LE(p.date, 12); h.writeUInt32LE(p.crc >>> 0, 14)
    h.writeUInt32LE(p.z64 ? MAX32 : p.csize, 18); h.writeUInt32LE(p.z64 ? MAX32 : p.size, 22)
    h.writeUInt16LE(name.length, 26); h.writeUInt16LE(extra.length, 28)
    return Buffer.concat([h, name, extra])
  }
  const begin = (name, { method, size, csize, mtime }) => {
    check()
    const n = String(name).replace(/\\/g, '/').replace(/^\/+/, '')
    if (!n || n.split('/').some((x) => x === '..' || x === '.')) throw new Error(`Not a name for a part of a zip: ${name}`)
    if (names.has(n.toLowerCase())) throw new Error(`Two parts of the zip would both be called ${n}`)
    names.add(n.toLowerCase())
    const { time, date } = dosTime(mtime)
    return { name: n, method, crc: 0, size, csize, at: pos, time, date, z64: FORCE64 || size >= MAX32 || csize >= MAX32 || pos >= MAX32 }
  }

  // Bytes made here (a document): deflated when that makes them smaller, unless they're packed already.
  async function add(name, data, { mtime, store = PACKED.test(name) } = {}) {
    check()
    const raw = Buffer.isBuffer(data) ? data : Buffer.from(data instanceof Uint8Array ? data : String(data))
    let body = raw
    let method = 0
    if (!store && raw.length > 64) {
      const packed = await deflate(raw)
      if (packed.length < raw.length) { body = packed; method = 8 }
    }
    const p = begin(name, { method, size: raw.length, csize: body.length, mtime })
    p.crc = crcOf(raw)
    await write(header(p))
    await write(body)
    parts.push(p)
    return { name: p.name, bytes: body.length }
  }

  // A file on disk, stored as it is, read a piece at a time (never whole in memory). onBytes(n): each
  // piece written. A file that changes size meanwhile (still being written) says so.
  async function addFile(name, src, { mtime, onBytes } = {}) {
    const st = await fs.promises.stat(src)
    if (!st.isFile()) throw new Error(`${name} isn't a file`)
    const p = begin(name, { method: 0, size: st.size, csize: st.size, mtime: mtime || st.mtime })
    const at = p.at
    await write(header(p))
    let crc = 0
    let got = 0
    if (st.size > 0) {
      const rs = fs.createReadStream(src, { start: 0, end: st.size - 1, highWaterMark: CHUNK, ...(signal ? { signal } : {}) })
      try {
        for await (const chunk of rs) {
          if (signal?.aborted) throw stopped()
          crc = crcOf(chunk, crc)
          await write(chunk)
          got += chunk.length
          onBytes?.(chunk.length)
        }
      } catch (e) {
        rs.destroy()
        if (signal?.aborted || e?.name === 'AbortError') throw stopped()
        throw e
      }
    }
    if (got !== st.size) throw new Error(`${name} changed while it was being added`)
    p.crc = crc
    // Its CRC, now it's known, in its header.
    const b = Buffer.alloc(4)
    b.writeUInt32LE(crc >>> 0, 0)
    await write(b, at + 14)
    parts.push(p)
    return { name: p.name, bytes: got }
  }

  // The list of parts and the end: the zip is whole. -> { bytes }.
  async function finish() {
    check()
    const cdAt = pos
    for (const p of parts) {
      const name = Buffer.from(p.name, 'utf8')
      const big = { size: FORCE64 || p.size >= MAX32, csize: FORCE64 || p.csize >= MAX32, at: FORCE64 || p.at >= MAX32 }
      const fields = [big.size && p.size, big.csize && p.csize, big.at && p.at].filter((x) => x !== false)
      const extra = fields.length ? Buffer.alloc(4 + fields.length * 8) : Buffer.alloc(0)
      if (fields.length) { extra.writeUInt16LE(1, 0); extra.writeUInt16LE(fields.length * 8, 2); fields.forEach((v, i) => extra.writeBigUInt64LE(BigInt(v), 4 + i * 8)) }
      const c = Buffer.alloc(46)
      c.writeUInt32LE(CEN, 0); c.writeUInt16LE((3 << 8) | 45, 4); c.writeUInt16LE(fields.length || p.z64 ? 45 : 20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(p.method, 10)
      c.writeUInt16LE(p.time, 12); c.writeUInt16LE(p.date, 14); c.writeUInt32LE(p.crc >>> 0, 16)
      c.writeUInt32LE(big.csize ? MAX32 : p.csize, 20); c.writeUInt32LE(big.size ? MAX32 : p.size, 24)
      c.writeUInt16LE(name.length, 28); c.writeUInt16LE(extra.length, 30); c.writeUInt16LE(0, 32); c.writeUInt16LE(0, 34); c.writeUInt16LE(0, 36)
      c.writeUInt32LE(((0o100644 << 16) >>> 0), 38); c.writeUInt32LE(big.at ? MAX32 : p.at, 42)
      await write(Buffer.concat([c, name, extra]))
    }
    const cdSize = pos - cdAt
    const n = parts.length
    const z64 = FORCE64 || n >= 0xffff || cdAt >= MAX32 || cdSize >= MAX32
    if (z64) {
      const at64 = pos
      const r = Buffer.alloc(56)
      r.writeUInt32LE(EOCD64, 0); r.writeBigUInt64LE(44n, 4); r.writeUInt16LE((3 << 8) | 45, 12); r.writeUInt16LE(45, 14)
      r.writeUInt32LE(0, 16); r.writeUInt32LE(0, 20); r.writeBigUInt64LE(BigInt(n), 24); r.writeBigUInt64LE(BigInt(n), 32)
      r.writeBigUInt64LE(BigInt(cdSize), 40); r.writeBigUInt64LE(BigInt(cdAt), 48)
      const l = Buffer.alloc(20)
      l.writeUInt32LE(LOC64, 0); l.writeUInt32LE(0, 4); l.writeBigUInt64LE(BigInt(at64), 8); l.writeUInt32LE(1, 16)
      await write(Buffer.concat([r, l]))
    }
    const e = Buffer.alloc(22)
    e.writeUInt32LE(EOCD, 0)
    e.writeUInt16LE(z64 ? 0xffff : n, 8); e.writeUInt16LE(z64 ? 0xffff : n, 10)
    e.writeUInt32LE(z64 ? MAX32 : cdSize, 12); e.writeUInt32LE(z64 ? MAX32 : cdAt, 16)
    await write(e)
    await fh.sync().catch(() => {})
    await fh.close()
    closed = true
    return { bytes: pos, parts: n }
  }

  // Stopped (Cancel, or it failed): closed, and the file deleted, so nothing half-written is left.
  async function abort() {
    if (!closed) { closed = true; await fh.close().catch(() => {}) }
    await fs.promises.rm(file, { force: true }).catch(() => {})
  }

  return { add, addFile, finish, abort, get bytes() { return pos } }
}
