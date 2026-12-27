// A web page or a picture fetched for Web Page to PDF and Markdown to PDF (docpdf.js): never from this
// computer or your local network unless you typed that address yourself. Each address a name
// resolves to is checked as it's connected to (no other lookup answers later, so a name can't point
// somewhere else once it's been checked), each redirect is checked again, and the answer is read
// only up to so many bytes (unpacked too), then dropped.
import http from 'node:http'
import https from 'node:https'
import dns from 'node:dns'
import net from 'node:net'
import zlib from 'node:zlib'

// This computer, your network and what's never a website: loopback, private, link-local, shared
// (CGNAT, Tailscale's 100.x), benchmarking, multicast and reserved, IPv6's own, and IPv4 inside IPv6.
const NEAR4 = new net.BlockList()
const NEAR6 = new net.BlockList() // (apart: a list with both checks IPv4 against its IPv6 ranges too)
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) NEAR4.addSubnet(a, n, 'ipv4')
// (Also IPv4 inside IPv6 however it's spelt, which INSIDE below reads only as DNS and URLs write it:
// 0::ffff:7f00:1 reaches this computer as ::ffff:127.0.0.1 does. And the old IPv4-compatible ::/96,
// a network's own NAT64 prefix 64:ff9b:1::/48, and site-local fec0::/10.)
for (const [a, n] of [['::', 96], ['::ffff:0:0', 96], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8], ['2002::', 16]]) NEAR6.addSubnet(a, n, 'ipv6')
// IPv4 inside IPv6 is as near as that IPv4 address: ::ffff:<IPv4> (mapped), and 64:ff9b::<IPv4>
// (an IPv6-only network's NAT64).
const INSIDE = /^(?:::ffff:|64:ff9b::)(?:([0-9a-f]{1,4}):([0-9a-f]{1,4})|(\d+\.\d+\.\d+\.\d+))$/i
export function near(address) {
  const a = String(address || '').replace(/^\[|\]$/g, '').replace(/%.*$/, '')
  const v = net.isIP(a)
  if (v === 4) return NEAR4.check(a, 'ipv4')
  if (v !== 6) return true // not an address at all: never connected to
  const m = INSIDE.exec(a)
  if (m) return m[3] ? near(m[3]) : near([parseInt(m[1], 16) >> 8, parseInt(m[1], 16) & 255, parseInt(m[2], 16) >> 8, parseInt(m[2], 16) & 255].join('.'))
  if (/^(0{0,4}:){5}ffff:/i.test(a) || /^::ffff:/i.test(a)) return true // another spelling of a mapped address
  return NEAR6.check(a, 'ipv6')
}
// An address typed as one on this computer or your network: an IP of it, localhost, or a .local name.
export function nearName(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (net.isIP(h)) return near(h)
  return h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local')
}

const fail = (message, code, where = null) => Object.assign(new Error(message), { code, where })

// GET url: { status, url (after redirects), type, body }. nearOk: the one origin ("http://host:port")
// that may be on this computer or your network (the address you typed); every other is refused,
// with code 'near' (and where: the host). most: the most bytes taken (unpacked), else code 'tooBig'.
// timeout: for all of it, wherever it's sent on to. lookup: for tests.
export async function get(url, { nearOk = null, most = 10e6, timeout = 20_000, signal = null, accept = '*/*', redirects = 5, lookup = dns.lookup } = {}) {
  let u = new URL(url)
  const by = Date.now() + timeout
  for (let hop = 0; ; hop++) {
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw fail('Only http and https addresses can be fetched.', 'scheme')
    const res = await once(u, { mayBeNear: u.origin === nearOk, most, timeout: Math.max(1, by - Date.now()), signal, accept, lookup })
    if (res.status >= 300 && res.status < 400 && res.location) {
      if (hop >= redirects) throw fail('That address sent Bridge AI on too many times.', 'redirects')
      u = new URL(res.location, u)
      continue
    }
    return { ...res, url: u.href }
  }
}

function once(u, { mayBeNear, most, timeout, signal, accept, lookup }) {
  return new Promise((resolve, reject) => {
    const host = u.hostname.replace(/^\[|\]$/g, '')
    if (net.isIP(host) && near(host) && !mayBeNear) return reject(fail(`${u.host} is on this computer or your local network.`, 'near', u.host))
    let done = false
    // (Over is over: the connection goes too, so a redirect or an answer that never ends stops coming.)
    const finish = (fn, v) => { if (done) return; done = true; clearTimeout(timer); signal?.removeEventListener('abort', onAbort); req.destroy(); fn(v) }
    // Every address the name has must be out on the internet: a name with one of them here is refused
    // whole, rather than tried on another of its addresses.
    const pinned = (name, opts, cb) => {
      lookup(name, { all: true }, (err, list) => {
        if (err) return cb(err)
        const all = Array.isArray(list) ? list : [{ address: list, family: net.isIP(list) }]
        if (!all.length) return cb(fail(`${name} has no address.`, 'ENOTFOUND'))
        if (!mayBeNear && all.some((x) => near(x.address))) return cb(fail(`${name} leads to this computer or your local network.`, 'near', name))
        if (opts?.all) return cb(null, all)
        cb(null, all[0].address, all[0].family)
      })
    }
    const req = (u.protocol === 'https:' ? https : http).request(u, {
      method: 'GET', agent: false, lookup: pinned,
      headers: { 'user-agent': 'Bridge-AI/1.0', accept, 'accept-encoding': 'gzip, deflate, br' },
    }, (res) => {
      res.on('error', (e) => finish(reject, e))
      const status = res.statusCode || 0
      if (status >= 300 && status < 400) return finish(resolve, { status, location: res.headers.location || null })
      const len = Number(res.headers['content-length'] || 0)
      if (len > most && !res.headers['content-encoding']) return finish(reject, fail('That answer is too large.', 'tooBig'))
      const enc = String(res.headers['content-encoding'] || '').toLowerCase().trim()
      const unpack = enc === 'gzip' || enc === 'x-gzip' ? zlib.createGunzip() : enc === 'deflate' ? zlib.createInflate() : enc === 'br' ? zlib.createBrotliDecompress() : null
      const body = unpack ? res.pipe(unpack) : res
      const parts = []
      let n = 0
      body.on('data', (c) => {
        n += c.length
        if (n > most) { unpack?.destroy(); return finish(reject, fail('That answer is too large.', 'tooBig')) }
        parts.push(c)
      })
      body.on('end', () => finish(resolve, { status, type: String(res.headers['content-type'] || ''), body: Buffer.concat(parts, n) }))
      if (unpack) unpack.on('error', (e) => finish(reject, e))
    })
    const onAbort = () => finish(reject, fail('Stopped.', 'aborted'))
    const timer = setTimeout(() => finish(reject, fail('It took too long to answer.', 'timeout')), timeout)
    req.on('error', (e) => finish(reject, e))
    if (signal?.aborted) return onAbort()
    signal?.addEventListener('abort', onAbort, { once: true })
    req.end()
  })
}
