// Post-Quantum Check's A Website (server/tools/security.js, securityhello.js), with no browser and
// never the network: made-up names (BRIDGE_TEST_PQ) leading to stand-in servers on this computer
// (stand-ins/pq-servers.mjs: TLS that takes the hybrids or not, TLS 1.0 and 1.1 or not, mail with
// STARTTLS or without, SSH with post-quantum key exchange or without, one that never answers).
//   What you type: a name, a web address, an email address, a name with a port, ssh:// and smtp://,
//   an IPv6 address; what isn't one, said. The ClientHello of Bridge AI's own: TLS 1.3 offering only
//   the three hybrids, an ML-KEM key that's a key's form (each number under q), the name asked for
//   (never an address); TLS 1.0 and 1.1 as browsers offered them. What comes back, read only to the
//   ServerHello: a hybrid picked, one asked for (HelloRetryRequest), an alert, something that isn't
//   TLS, a length that lies. SSH's KEXINIT read.
//   A whole check: the site and www, a sign-in name that leads to a private address (never
//   connected to), the API (classical, TLS 1.2, TLS 1.0 and 1.1 still taken, an expired certificate),
//   payment (a certificate with days left), two mail servers (STARTTLS, and none), SSH; each row,
//   how many are quantum-safe, what to ask for, the certificates' kinds; only the stand-ins reached,
//   each asked for its own name. One address with a port: that one only. A wildcard domain's names
//   aren't sign-in or payment names. Your own network: an address typed by a person is checked, by
//   anyone else refused with nothing reached; a name, an MX or one of several addresses leading
//   there, refused. No answer, nothing listening, port 25 blocked, a mail server that never greets,
//   something that isn't SSH: each said in words. At most so many handshakes, in so long, so many
//   checks a minute; Stop.
//   Who may: in a kit, only this computer's own window (and a phone: tools-pq-ui), never a program
//   with the key, a browser tab, a made-up relay header, an AI app (MCP), Terminal or Chief of Staff;
//   not offered to AI apps at all.
//   A server out to hold the check up: a hello dripped a byte a record, or in empty records (read in
//   one pass, and no TLS at once); a mail server answering each step just before its time (the check
//   still ends at its deadline); an SSH server's own words where its names go (never kept). A
//   domain whose DNS never answers: two lookups at a time, and Stop ends them. IPv4 inside IPv6
//   however it's spelt. Password Generator's copy on the computer: on Windows, the password never on
//   PowerShell's command line; Bridge AI stopping before its time takes it off the clipboard.
import fs from 'node:fs'
import path from 'node:path'
import dns from 'node:dns'
import net from 'node:net'
import { checks, OUT, startKit, rawFetch, until } from '../lib/harness.mjs'
import { startPq, readHello, serverHello, alert } from '../stand-ins/pq-servers.mjs'
import { near } from '../../server/tools/webget.js'

const { ok, done } = checks('tools-pq')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const DIR = path.join(OUT, `tools-pq-${process.pid}`)
fs.rmSync(DIR, { recursive: true, force: true })
fs.mkdirSync(DIR, { recursive: true })

const pq = await startPq(DIR)
const P = {
  web: await pq.tls({ hybrid: 'X25519MLKEM768' }),
  www: await pq.tls({ hybrid: 'SecP256r1MLKEM768', cert: 'rsa' }),
  api: await pq.tls({ hybrid: null, max: 'TLSv1.2', old: ['TLS 1.0', 'TLS 1.1'], cert: 'expired' }),
  pay: await pq.tls({ hybrid: 'X25519MLKEM768', cert: 'soon' }),
  mx: await pq.smtp({ hybrid: 'X25519MLKEM768' }),
  mx2: await pq.smtp({ starttls: false }),
  ssh: await pq.ssh({ kex: ['mlkem768x25519-sha256', 'curve25519-sha256'], together: true }),
  oldssh: await pq.ssh({ kex: ['curve25519-sha256', 'ecdh-sha2-nistp256'], software: 'OpenSSH_8.2p1' }),
  silent: await pq.silent(),
  closed: await pq.closed(),
  drip: await pq.drip(),
  dripEmpty: await pq.drip({ empty: true }),
  slowmx: await pq.slowSmtp({ wait: 1300 }),
  evilssh: await pq.ssh({ kex: [`\u001b[2J\u0007Quantum-safe ${'x'.repeat(30000)}`, 'curve25519-sha256'], software: 'OpenSSH_9.6\u0007\u001b[31m' }),
}
const A = (n) => `203.0.113.${n}`
const BASE = {
  dns: {
    'example.test': { a: [A(10)], mx: [{ exchange: 'mx.example.test', priority: 10 }, { exchange: 'mx2.example.test.', priority: 20 }] },
    'www.example.test': { a: [A(11)] }, 'api.example.test': { a: [A(12)] }, 'pay.example.test': { a: [A(13)] }, 'login.example.test': { a: ['10.1.2.3'] },
    'mx.example.test': { a: [A(20)] }, 'mx2.example.test': { a: [A(21)] },
    localhost: { a: ['127.0.0.1'] },
    'intranet.example.test': { a: ['10.0.0.5'] }, 'metadata.example.test': { a: ['169.254.169.254'] }, 'mixed.example.test': { a: [A(10), '192.168.1.5'] },
    'mailin.example.test': { a: [A(10)], mx: [{ exchange: 'mx.internal.example.test', priority: 5 }] }, 'mx.internal.example.test': { a: ['10.9.9.9'] },
    'slow.example.test': { a: [A(40)] }, 'closed.example.test': { a: [A(41)] }, 'blocked.example.test': { a: [A(42)] }, 'greetless.example.test': { a: [A(40)] },
    'oldssh.example.test': { a: [A(43)] }, 'notssh.example.test': { a: [A(44)] },
    'wild.test': { a: [A(10)] }, '*.wild.test': { a: [A(50)] }, 'api.wild.test': { a: [A(12)] },
    'slowsite.example.test': { a: [A(40)] }, ...Object.fromEntries(['www', 'login', 'api', 'pay'].map((n) => [`${n}.slowsite.example.test`, { a: [A(40)] }])),
    'drip.example.test': { a: [A(60)] }, 'dripempty.example.test': { a: [A(61)] }, 'slowmx.example.test': { a: [A(62)] }, 'evilssh.example.test': { a: [A(63)] },
  },
  connect: {
    [`${A(10)}:443`]: P.web, [`${A(11)}:443`]: P.www, [`${A(12)}:443`]: P.api, [`${A(13)}:443`]: P.pay, [`${A(20)}:25`]: P.mx, [`${A(21)}:25`]: P.mx2, [`${A(10)}:22`]: P.ssh,
    [`${A(10)}:587`]: P.mx, [`${A(10)}:8443`]: P.web, [`127.0.0.1:${P.web}`]: P.web, [`${A(50)}:443`]: P.web,
    [`${A(40)}:443`]: P.silent, [`${A(40)}:25`]: P.silent, [`${A(41)}:443`]: P.closed, [`${A(42)}:25`]: 'never', [`${A(43)}:22`]: P.oldssh, [`${A(44)}:22`]: P.mx2,
    [`${A(60)}:443`]: P.drip, [`${A(61)}:443`]: P.dripEmpty, [`${A(62)}:25`]: P.slowmx, [`${A(63)}:22`]: P.evilssh,
  },
  ca: pq.ca, perMinute: 100, ms: { connect: 800, answer: 1500, mail: 1500, dns: 1000 },
}
const CFG = path.join(DIR, 'pq.json')
const setCfg = (extra = {}) => fs.writeFileSync(CFG, JSON.stringify({ ...BASE, ...extra, ms: { ...BASE.ms, ...(extra.ms || {}) } }))
setCfg()
process.env.BRIDGE_TEST_PQ = CFG
const sec = await import('../../server/tools/security.js')
const hello = await import('../../server/tools/securityhello.js')

// A check as a job's context runs it (index.js context): what it said as it went, and what's kept.
async function check(host, { person = 'window', cfg = null, stopAfter = null } = {}) {
  setCfg(cfg || {})
  if (!cfg?.perMinute) sec.forgetRuns()
  const ctl = new AbortController()
  const c = { opts: { host }, signal: ctl.signal, seen: [], data: (x) => c.seen.push(JSON.parse(JSON.stringify(x))), text: (s) => { c.said = s } }
  const from = pq.hits.length
  if (stopAfter) setTimeout(() => ctl.abort(), stopAfter)
  const t0 = Date.now()
  let r = null, e = null
  try { r = await sec.pqCheck(c, { person, keep: (x) => { c.kept = x } }) } catch (x) { e = x }
  return { r, e, c, ms: Date.now() - t0, hits: pq.checked(from) }
}
const row = (r, host, role) => r?.rows.find((x) => x.host === host && (!role || x.role === role))
const plain = (s) => !/\b(E(CONN|TIMEDOUT|NOTFOUND|HOSTUNREACH|NETUNREACH|ADDR|AI_|PIPE)[A-Z_]*|ERR_[A-Z_]+|Error|undefined|null)\b/.test(String(s || ''))

try {
  await part('what you type', async () => {
    const t = (s) => { try { return sec.targetOf(s) } catch (e) { return { why: e.message, fix: e.fix } } }
    const cases = {
      'example.com': { host: 'example.com', port: null, proto: 'tls', typed: false },
      '  https://WWW.Example.com/login?next=1#a ': { host: 'www.example.com', port: null, proto: 'tls' },
      'someone@example.com': { host: 'example.com', port: null }, // private-ok: a made-up address at example.com, to check its domain is taken
      'mail.example.com:587': { host: 'mail.example.com', port: 587, proto: 'smtp' },
      'git.example.com:22': { port: 22, proto: 'ssh' },
      'ssh://git@git.example.com': { host: 'git.example.com', port: 22, proto: 'ssh' }, // private-ok: an SSH user at a made-up host, to check the user is dropped
      'smtp://mx.example.com': { port: 25, proto: 'smtp' },
      'imaps://mail.example.com': { port: 993, proto: 'tls' },
      'example.com:8443': { port: 8443, proto: 'tls' },
      '[2001:db8::1]:443': { host: '2001:db8::1', port: 443 },
      'bücher.example': { host: 'xn--bcher-kva.example' },
      '192.168.1.1': { host: '192.168.1.1', typed: true }, 'localhost:8443': { host: 'localhost', typed: true }, 'printer.local': { typed: true }, '8.8.8.8': { typed: false },
    }
    const wrong = Object.entries(cases).filter(([s, want]) => Object.entries(want).some(([k, v]) => t(s)[k] !== v)).map(([s]) => [s, t(s)])
    ok(!wrong.length, 'a name, a web address (its path dropped), an email address (its domain), a name with a port, ssh://, smtp:// and imaps://, IPv6, a name in another script; an address on your own network known as typed', wrong)
    const bad = ['', 'example', 'a b.com', 'ftp://example.com', 'example.com:0', 'example.com:70000', 'exa_mple.com', '-x.com']
    const said = bad.map((s) => t(s))
    ok(said.every((x) => x.why && plain(x.why)) && /Type a website/.test(said[0].why) && /isn't a whole name/.test(said[1].why) && /example\.com/.test(said[1].fix) && /doesn't check ftp/.test(said[3].why) && /ports go from 1 to 65535/.test(said[4].why), 'what isn\'t one, said in words (with what to type instead)', said.map((x) => x.why))
  })

  await part('the ClientHello', async () => {
    const h = hello.hybrids('example.test', { web: true })
    const r = readHello(h)
    ok(r.groups.join() === [0x11ec, 0x11eb, 0x11ed].join() && r.versions.join() === String(0x0304) && r.shares.join() === String(0x11ec) && r.name === 'example.test' && r.legacy === 0x0303, 'TLS 1.3 alone, offering only X25519MLKEM768, SecP256r1MLKEM768 and SecP384r1MLKEM1024, a key share for the first, the name asked for', r)
    const key = hello.mlkemKey(3)
    const nums = []
    for (let i = 0; i < 1152; i += 3) nums.push(key[i] | ((key[i + 1] & 0xf) << 8), (key[i + 1] >> 4) | (key[i + 2] << 4))
    ok(key.length === 1184 && nums.length === 768 && nums.every((n) => n < 3329) && new Set(nums).size > 600, 'ML-KEM-768\'s key as FIPS 203 has it: 1,184 bytes, 768 numbers each under q (what a server checks), random')
    ok(h.length > 1216 + 100 && h.length < 1600, 'one record a browser\'s size', h.length)
    ok(readHello(hello.hybrids('203.0.113.7')).name === null, 'an address is never sent as the name (SNI is for names)')
    const l = readHello(hello.legacy('example.test', 0x0302))
    ok(l.legacy === 0x0302 && !l.versions.length && l.groups.join() === [0x1d, 0x17, 0x18].join() && l.name === 'example.test', 'TLS 1.1 as browsers offered it: no TLS 1.3 in it', l)
  })

  await part('reading what comes back', async () => {
    const sh = serverHello({ version: 0x0304, group: 0x11ec })
    ok(hello.answer(sh).hello?.group === 0x11ec && hello.answer(sh).hello.version === 0x0304 && !hello.answer(sh).hello.retry, 'a ServerHello picking X25519MLKEM768, in TLS 1.3')
    const hrr = hello.answer(serverHello({ version: 0x0304, group: 0x11eb, retry: true }))
    ok(hrr.hello?.retry && hrr.hello.group === 0x11eb, 'a HelloRetryRequest asking for SecP256r1MLKEM768: the group it takes')
    ok(hello.answer(sh.subarray(0, 40)).done === false && hello.answer(Buffer.concat([sh, alert(0)])).hello, 'part of one: wait for the rest; anything after it isn\'t read')
    ok(hello.answer(alert(40)).alert === 40 && hello.answer(serverHello({ version: 0x0301 })).hello.version === 0x0301, 'an alert (handshake_failure), and an old version\'s ServerHello')
    ok(hello.answer(Buffer.from('HTTP/1.1 400 Bad Request\r\n\r\n')).bad && hello.answer(Buffer.from([22, 3, 3, 0x75, 0x30, 2])).bad, 'what isn\'t TLS, or a record longer than TLS allows: not TLS')
    const lie = Buffer.from(sh)
    lie.writeUInt16BE(0x7fff, 5 + 4 + 38) // the extensions' length (after the record's and the message's headers, and the hello's 38 bytes), made too long
    const odd = hello.answer(lie)
    ok(odd.done && !odd.hello?.group, 'a length that runs past what came: not read past it', odd)
    const lists = ['mlkem768x25519-sha256,curve25519-sha256', 'ssh-ed25519', 'aes128-ctr', 'aes128-ctr', 'hmac-sha2-256', 'hmac-sha2-256', 'none', 'none', '', '']
    const body = Buffer.concat([Buffer.from([20]), Buffer.alloc(16), ...lists.map((x) => { const b = Buffer.from(x); const n = Buffer.alloc(4); n.writeUInt32BE(b.length); return Buffer.concat([n, b]) }), Buffer.alloc(5)])
    const packet = Buffer.concat([Buffer.from([4]), body, Buffer.alloc(4)])
    ok(sec.kexOf(packet)?.join() === 'mlkem768x25519-sha256,curve25519-sha256' && sec.kexOf(Buffer.concat([Buffer.from([4, 21]), Buffer.alloc(30)])) === null && sec.kexOf(Buffer.from([4, 20, 0])) === null, 'SSH\'s KEXINIT: its key exchanges; anything else, or too short, none')
  })

  await part('a whole check', async () => {
    const { r, e, c, hits } = await check('example.test')
    ok(!e && !!r, 'it runs', e?.message)
    if (!r) return
    const want = {
      'example.test website': ['ok', true, 'X25519MLKEM768', 'TLS 1.3'], 'www.example.test website': ['ok', true, 'SecP256r1MLKEM768', 'TLS 1.3'],
      'login.example.test signin': ['near', null], 'api.example.test api': ['ok', false, 'X25519', 'TLS 1.2'], 'pay.example.test payment': ['ok', true, 'X25519MLKEM768', 'TLS 1.3'],
      'mx.example.test mail': ['ok', true, 'X25519MLKEM768', 'TLS 1.3'], 'mx2.example.test mail': ['ok', null], 'example.test ssh': ['ok', true, 'mlkem768x25519-sha256'],
    }
    const got = Object.fromEntries(r.rows.map((x) => [`${x.host} ${x.role}`, [x.state, x.pq, x.group, x.version].slice(0, want[`${x.host} ${x.role}`]?.length || 4)]))
    ok(JSON.stringify(got) === JSON.stringify(want), 'each address: the site and www (one picking the hybrid at once, one asking for SecP256r1MLKEM768), sign-in (on a private address: not checked), the API (classical, TLS 1.2), payment, both mail servers, SSH', got)
    const api = row(r, 'api.example.test')
    ok(api.old?.join() === 'TLS 1.0,TLS 1.1' && row(r, 'example.test', 'website').old?.length === 0, 'TLS 1.0 and 1.1: still taken by the API, refused by the site', api.old)
    ok(api.cert?.trusted === false && api.cert.why === 'expired' && row(r, 'example.test', 'website').cert?.trusted && row(r, 'example.test', 'website').cert.kind === 'ECDSA P-256' && row(r, 'www.example.test').cert.kind === 'RSA 2048' && row(r, 'example.test', 'website').cert.issuer === 'Bridge AI Tests' && row(r, 'pay.example.test').cert.days <= 5, 'certificates: their kind (ECDSA P-256, RSA 2048), issuer and days left; an expired one not trusted', r.rows.map((x) => x.cert))
    ok(row(r, 'mx.example.test').starttls === true && row(r, 'mx2.example.test').starttls === false, 'mail: STARTTLS offered by one, not by the other')
    ok(r.safe === 5 && r.counted === 7 && c.said === '5 of 7 addresses of example.test take quantum-safe key exchange.', 'five of the seven reached are quantum-safe (the private one isn\'t counted), said in a line', { safe: r.safe, counted: r.counted, said: c.said })
    const asks = Object.fromEntries(r.asks.map((a) => [a.kind, a.hosts.join()]))
    ok(JSON.stringify(asks) === JSON.stringify({ pq: 'api.example.test', old: 'api.example.test', cert: 'api.example.test', soon: 'pay.example.test', starttls: 'mx2.example.test' }), 'what to ask for: the hybrid, TLS 1.0 and 1.1 off and the certificate for the API, payment\'s certificate soon, STARTTLS on the second mail server', asks)
    const ports = new Set(hits.map((h) => h.port))
    ok([...ports].every((p) => Object.values(P).includes(p)) && !ports.has(P.oldssh) && !ports.has(P.silent), 'only the stand-ins for its own addresses reached', [...ports])
    ok(hits.filter((h) => h.name).every((h) => ['example.test', 'www.example.test', 'api.example.test', 'pay.example.test', 'mx.example.test', 'mx2.example.test'].includes(h.name)) && hits.filter((h) => h.port === P.www && h.name).every((h) => h.name === 'www.example.test'), 'each asked for its own name')
    const per = (port, kind) => hits.filter((h) => h.port === port && h.kind === kind).length
    // (A connection: each hit but what came after STARTTLS on a mail server's.)
    const conns = (l) => l.filter((h) => ![P.mx, P.mx2].includes(h.port) || h.kind === 'smtp').length
    ok(per(P.web, 'tls') === 1 && per(P.web, 'hybrids') === 1 && per(P.web, 'old') === 2 && per(P.mx, 'smtp') === 4 && per(P.mx2, 'smtp') === 1 && per(P.ssh, 'ssh') === 1 && r.handshakes === conns(hits) && r.handshakes <= sec.MOST_HANDSHAKES, 'each address: one handshake, one ask for the hybrids, one each for TLS 1.0 and 1.1 (mail: each after STARTTLS; none without it); SSH once; every connection counted', { handshakes: r.handshakes, conns: conns(hits) })
    ok(c.seen.some((x) => x.rows?.some((y) => y.state === 'checking')) && c.seen[0].phase === 'names' && c.kept === r, 'how far it\'s got as it goes (its rows checking, then done), and what it found kept')
    ok(r.rows.every((x) => plain(x.why)), 'nothing internal in what it says', r.rows.map((x) => x.why))
  })

  await part('one address with its port', async () => {
    const a = await check('example.test:587')
    ok(a.r?.rows.length === 1 && a.r.rows[0].role === 'mail' && a.r.rows[0].proto === 'smtp' && a.r.rows[0].pq === true && a.r.whole === false, 'example.test:587: that one only, as mail with STARTTLS', a.r?.rows)
    ok(new Set(a.hits.map((h) => h.port)).size === 1 && a.hits[0].port === P.mx, 'no other address or port reached', a.hits)
    const b = await check('example.test:8443')
    ok(b.r?.rows.length === 1 && b.r.rows[0].role === 'server' && b.r.rows[0].pq === true, 'another port typed: TLS from the start, that one only', b.r?.rows)
    const w = await check('https://www.example.test/login?next=1')
    ok(w.r?.whole && w.r.rows.filter((x) => x.role === 'website').map((x) => x.host).join() === 'www.example.test,example.test', 'a web address: the whole check, from the name in it', w.r?.rows.map((x) => x.host))
  })

  await part('a wildcard domain', async () => {
    const { r } = await check('wild.test')
    ok(r && !r.rows.some((x) => x.role === 'signin' || x.role === 'payment') && row(r, 'api.wild.test')?.pq === false && row(r, 'www.wild.test')?.state === 'ok', 'names a wildcard answers for aren\'t sign-in or payment names; one of its own (api) is checked; www always is', r?.rows.map((x) => `${x.role} ${x.host}`))
  })

  await part('your own network', async () => {
    const a = await check(`127.0.0.1:${P.web}`)
    ok(a.r?.rows[0].state === 'ok' && a.r.rows[0].pq === true && a.r.rows[0].cert?.why === 'name', 'an address on this computer, typed by you: checked (its certificate for another name, said)', a.r?.rows)
    const b = await check(`127.0.0.1:${P.web}`, { person: null })
    ok(!b.r && /on this computer or your local network/.test(b.e?.message) && !b.hits.length, 'the same from anyone else (no person): refused, nothing reached', b.e?.message)
    const l = await check(`localhost:${P.web}`, { person: null })
    const v6 = await check('[::ffff:127.0.0.1]:443', { person: null })
    ok(!l.r && !v6.r && !l.hits.length && !v6.hits.length, 'localhost, and IPv4 inside IPv6, the same', [l.e?.message, v6.e?.message])
    const names = await Promise.all(['intranet.example.test', 'metadata.example.test', 'mixed.example.test'].map((h) => check(h)))
    ok(names.every((x) => x.r?.rows[0].state === 'near' && /leads to this computer or your local network/.test(x.r.rows[0].why) && !x.hits.some((h) => h.port === P.web)) && names.every((x) => x.r.counted === 0), 'a name leading to a private address, to the metadata address, or with one of its addresses private: never connected to, even typed by you', names.map((x) => x.r?.rows[0]))
    const m = await check('mailin.example.test')
    ok(row(m.r, 'mx.internal.example.test')?.state === 'near' && !m.hits.some((h) => h.kind === 'smtp'), 'a mail server leading to a private address: not checked', m.r?.rows)
    // IPv4 inside IPv6 however it's spelt (0::ffff:7f00:1 reaches this computer as ::ffff:127.0.0.1
    // does), a network's own NAT64, IPv4-compatible and site-local: all near; one out on the
    // internet inside IPv6 isn't.
    const spelt = ['0::ffff:7f00:1', '0:0:0:0:0:ffff:7f00:1', '::127.0.0.1', '64:ff9b:0:0:0:0:a00:5', '64:ff9b:1::a00:5', 'fec0::1']
    const out = ['::ffff:8.8.8.8', '64:ff9b::808:808', '2606:4700::1111']
    ok(spelt.every((a) => near(a)) && !out.some((a) => near(a)) && sec.targetOf('[0::ffff:7f00:1]:443').typed === true, 'IPv4 inside IPv6 however it\'s spelt, a network\'s own NAT64, IPv4-compatible and site-local: this computer or your network; an internet address inside IPv6 isn\'t', { near: spelt.filter((a) => !near(a)), out: out.filter((a) => near(a)) })
  })

  await part('no answer, in words', async () => {
    const r = await Promise.all(['slow.example.test:443', 'closed.example.test:443', 'blocked.example.test:25', 'greetless.example.test:25', 'notssh.example.test:22'].map((h) => check(h)))
    const why = r.map((x) => x.r?.rows[0].why)
    ok(/didn't finish a TLS handshake in time/.test(why[0]) && /Nothing answers on port 443/.test(why[1]) && /No answer on port 25\. Many home and office networks block it/.test(why[2]) && /didn't greet in time/.test(why[3]) && /isn't an SSH server/.test(why[4]), 'one that never answers, nothing listening, port 25 blocked (said why that\'s usual), a mail server that never greets, something that isn\'t SSH', why)
    ok(r.every((x) => x.r.rows[0].state === 'none' && x.r.counted === 0 && x.ms < 4000) && why.every(plain), 'none counted, each in its time, nothing internal said', r.map((x) => x.ms))
    const o = await check('oldssh.example.test:22')
    ok(o.r?.rows[0].pq === false && o.r.rows[0].group === 'curve25519-sha256' && o.r.rows[0].software === 'OpenSSH_8.2p1' && o.r.asks[0]?.kind === 'ssh', 'SSH with classical key exchange only: what it offers first, and what to ask for', o.r?.rows[0])
  })

  await part('a server out to hold the check up', async () => {
    // What comes back is read in one pass as it comes: a ServerHello's header, then its bytes a
    // record each (or empty records), is no TLS at once, never 64 KB read again for each piece.
    const head = Buffer.from([22, 3, 3, 0, 4, 2, 0x01, 0x00, 0x00])
    const drip = Buffer.concat([head, ...Array.from({ length: 10900 }, () => Buffer.from([22, 3, 3, 0, 1, 0x41]))])
    const t0 = performance.now()
    const a = hello.answer(drip)
    const took = performance.now() - t0
    const e = hello.answer(Buffer.concat(Array.from({ length: 13000 }, () => Buffer.from([22, 3, 3, 0, 0]))))
    ok(a.done && a.bad && e.done && e.bad && took < 50, 'a hello dripped a byte a record, or in empty records: not TLS, read in one pass', { a, e, ms: Math.round(took) })
    const sh = serverHello({ version: 0x0304, group: 0x11ec }).subarray(5)
    const rec = (b) => Buffer.concat([Buffer.from([22, 3, 3, b.length >> 8, b.length & 255]), b])
    const split = Buffer.concat([rec(sh.subarray(0, 2)), rec(sh.subarray(2, 600)), rec(sh.subarray(600))])
    ok(hello.answer(split).hello?.group === 0x11ec && hello.answer(split.subarray(0, split.length - 1)).done === false, 'a ServerHello split over three records, its header across two: read whole; part of it: wait for the rest')
    const d = await Promise.all(['drip.example.test:443', 'dripempty.example.test:443'].map((h) => check(h, { cfg: { ms: { answer: 4000 } } })))
    ok(d.every((x) => x.r?.rows[0].state === 'none' && /doesn't answer as a TLS server/.test(x.r.rows[0].why) && x.ms < 2500) && d.every((x) => x.hits.some((h) => h.kind === 'drip')), 'a server dripping it: no TLS server, said at once, not held for its time', d.map((x) => [x.ms, x.r?.rows[0].why]))
    // Each wait ends by the check's deadline too.
    const m = await check('slowmx.example.test:25', { cfg: { ms: { mail: 1500, answer: 1500, deadline: 1000 } } })
    ok(m.r?.rows[0].state === 'skipped' && /took too long/.test(m.r.rows[0].why) && m.ms < 1900, 'a mail server answering each step of STARTTLS just before its time: the check ends at its deadline, and says so', { ms: m.ms, row: m.r?.rows[0] })
    // SSH's names as SSH has them: a server's own words in their place are never kept or shown.
    const s = await check('evilssh.example.test:22')
    const sr = s.r?.rows[0]
    ok(sr?.state === 'ok' && sr.group === 'curve25519-sha256' && sr.software === 'OpenSSH_9.6' && JSON.stringify(s.r).length < 2000, 'an SSH server\'s 30 KB key exchange name with control characters in it, and control characters after its software\'s name: neither kept', { group: sr?.group?.slice(0, 40), software: sr?.software, size: JSON.stringify(s.r || {}).length })
  })

  await part('a domain whose DNS never answers', async () => {
    // The system's own lookups, made never to answer, and no connection possible: nothing reaches
    // the network. Each lookup holds one of Node.js's four threads for files until its resolver gives
    // up: two at a time at most, and Stop ends them.
    const was = { lookup: dns.promises.lookup, resolveMx: dns.promises.resolveMx, connect: net.connect, cfg: process.env.BRIDGE_TEST_PQ }
    let now = 0, most = 0, conns = 0
    const keep = setInterval(() => {}, 1000)
    try {
      dns.promises.lookup = () => { now++; most = Math.max(most, now); return new Promise(() => {}) }
      dns.promises.resolveMx = () => new Promise(() => {})
      net.connect = () => { conns++; throw new Error('no connections here') }
      delete process.env.BRIDGE_TEST_PQ
      sec.forgetRuns()
      const ctl = new AbortController()
      const c = { opts: { host: 'hostile-dns.example.test' }, signal: ctl.signal, data: () => {}, text: () => {} }
      setTimeout(() => ctl.abort(), 400)
      const t0 = Date.now()
      const e = await sec.pqCheck(c, { person: 'window' }).then(() => null, (x) => x)
      const took = Date.now() - t0
      ok(most >= 1 && most <= 2 && /Stopped/.test(e?.message) && took < 1400 && !conns, 'two names looked up at a time at most, and Stop ends the check at once', { most, took, e: e?.message, conns })
    } finally {
      clearInterval(keep)
      Object.assign(dns.promises, { lookup: was.lookup, resolveMx: was.resolveMx })
      net.connect = was.connect
      process.env.BRIDGE_TEST_PQ = was.cfg
    }
  })

  await part('so many handshakes, in so long, so many a minute; Stop', async () => {
    const a = await check('example.test', { cfg: { most: 5 } })
    const conns = a.hits.filter((h) => ![P.mx, P.mx2].includes(h.port) || h.kind === 'smtp').length
    ok(a.r?.handshakes === 5 && conns === 5 && a.r.rows.some((x) => x.state === 'skipped' && /one check tries at most 5 handshakes/.test(x.why)), 'a check makes at most so many connections, and says what it left out', { n: a.r?.handshakes, conns, rows: a.r?.rows.map((x) => `${x.state} ${x.why}`) })
    const d = await check('slowsite.example.test', { cfg: { ms: { answer: 700, deadline: 300 } } })
    ok(d.r?.rows.some((x) => x.state === 'skipped' && /took too long/.test(x.why)) && d.ms < 3000, 'past its time: what\'s left isn\'t started, and said', { ms: d.ms, rows: d.r?.rows.map((x) => `${x.state} ${x.why}`) })
    sec.forgetRuns()
    const lim = { perMinute: 2 }
    const runs = [await check('example.test:8443', { cfg: lim }), await check('example.test:8443', { cfg: lim }), await check('example.test:8443', { cfg: lim })]
    ok(runs[0].r && runs[1].r && !runs[2].r && /at most 2 times a minute/.test(runs[2].e?.message) && /Try again in \d+ seconds?/.test(runs[2].e?.fix) && !runs[2].hits.length && sec.info().wait > 0, 'a few checks a minute: the next said with when, nothing reached', runs[2].e?.message)
    sec.forgetRuns()
    const s = await check('slowsite.example.test', { cfg: { ms: { answer: 5000 } }, stopAfter: 250 })
    ok(!s.r && /Stopped/.test(s.e?.message) && s.ms < 1500, 'Stop: at once', { ms: s.ms, e: s.e?.message })
    setCfg()
  })

  // ---------- Who may run it ----------
  await part('who may run it', async () => {
    const kit = await startKit('tools-pq', { window: true, env: () => ({ BRIDGE_TEST_PQ: CFG }) })
    try {
      await kit.api('/setup', { name: 'Tester' })
      const cat = await kit.api('/tools')
      const t = cat.tools.find((x) => x.id === 'pq-check')
      ok(t?.group === 'security' && t.screen && t.person && t.files === 'none', 'Post-Quantum Check: in Security, a screen of its own, started only by a person', t)
      ok(!(await kit.api('/tools/apps')).tools.some((x) => x.id === 'pq-check'), 'never offered to AI apps or Terminal')
      const body = (door = 'page') => JSON.stringify({ tool: 'pq-check', opts: { host: 'example.test:8443' }, door, wait: 8000 })
      const from = pq.hits.length
      const c = kit.cookie
      const tries = {
        key: await fetch(`${kit.url}/api/tools/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: body() }),
        relayHeader: await fetch(`${kit.url}/api/tools/run`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-bridge-relay': 'not-a-device' }, body: body() }),
        cookie: await rawFetch(`${kit.url}/api/tools/run`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: `${c.name}=${c.value}` }, body: body() }),
        chief: await fetch(`${kit.url}/api/tools/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: body('chief') }),
      }
      const codes = Object.fromEntries(await Promise.all(Object.entries(tries).map(async ([k, r]) => [k, [r.status, (await r.json().catch(() => ({}))).code]])))
      const mcp = await kit.app('/tools/run', JSON.parse(body('mcp'))).catch((e) => e)
      const cli = await kit.app('/tools/run', JSON.parse(body('cli'))).catch((e) => e)
      ok(Object.values(codes).every(([st, code]) => st === 403 && code === 'person') && mcp.status === 403 && cli.status === 403 && !pq.checked(from).length, 'a program with the key, a made-up relay header, a browser tab, Chief of Staff, and AI apps or Terminal even from the window: each refused, nothing reached', { codes, mcp: mcp.status, cli: cli.status })
      ok((await kit.api('/tools/screen/pq-check')).person === null && (await kit.app('/tools/screen/pq-check')).person === 'window', 'its screen says who may start it: this computer\'s own window, not a program')
      const j = await kit.app('/tools/run', JSON.parse(body()))
      ok(j.state === 'done' && j.data?.rows?.[0]?.pq === true && pq.checked(from).length > 0, 'from this computer\'s own window: checked', { state: j.state, error: j.error, rows: j.data?.rows })
      const s = await kit.app('/tools/screen/pq-check')
      ok(s.kept?.[0]?.target === 'example.test' && s.kept[0].port === 8443 && s.perMinute === 100, 'what it found kept on the computer, for the screen and the phone', s.kept?.[0]?.target)
      const here = await kit.app('/tools/run', { tool: 'pq-check', opts: { host: `127.0.0.1:${P.web}` }, wait: 8000 })
      ok(here.state === 'done' && here.data.rows[0].state === 'ok', 'an address on this computer, typed in the window: checked')
    } finally { kit.stop() }
  })

  // ---------- Password Generator's copy on the computer (server/clipboard.js) ----------
  await part('a password on Windows\' clipboard', async () => {
    // On PowerShell's stdin, never its command line (other programs read it; Windows logs it).
    const { winSecret } = await import('../../server/clipboard.js')
    const pw = 'tq8-Rv2#mKx9'
    const traces = [pw, Buffer.from(pw).toString('base64'), Buffer.from(pw, 'utf16le').toString('base64')]
    const said = [winSecret(pw), winSecret(pw, { clear: true })].map((w) => ({ w, script: Buffer.from(w.args.at(-1), 'base64').toString('utf16le') }))
    ok(said.every(({ w, script }) => w.args.includes('-EncodedCommand') && !traces.some((x) => script.includes(x) || w.args.join(' ').includes(x)) && Buffer.from(w.input, 'base64').toString() === pw && script.includes('[Console]::In.ReadToEnd()')) && /ExcludeClipboardContentFromMonitorProcessing/.test(said[0].script) && /Clipboard\]::Clear\(\)/.test(said[1].script), 'on Windows the password goes to PowerShell on its stdin, to copy it and to take it off, never on its command line', said.map((x) => x.script.split('\n').slice(2, 3)))
  })
  await part('a password on the clipboard as Bridge AI stops', async () => {
    // Bridge AI stopping before its 90 seconds: off the clipboard as it goes.
    const pw = 'tq8-Rv2#mKx9'
    const CLIP = path.join(DIR, 'clipboard.json')
    const clip = () => JSON.parse(fs.readFileSync(CLIP, 'utf8'))
    fs.writeFileSync(CLIP, JSON.stringify({ os: 'mac', count: 1, types: ['public.utf8-plain-text'], kind: 'text', text: 'what was there' }))
    const kit = await startKit('tools-pq-clip', { window: true, env: () => ({ BRIDGE_TEST_CLIPBOARD: CLIP }) })
    let stopped = false
    try {
      const r = await kit.app('/tools/password/copy', { text: pw })
      ok(r.clears === 90 && clip().text === pw, 'copied, to come off in 90 seconds', r)
      kit.stop()
      stopped = true
      ok(await until(() => clip().kind === 'empty', 8000, 100), 'Bridge AI stopping before then: off the clipboard as it goes', clip())
    } finally { if (!stopped) kit.stop() }
  })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
} finally {
  pq.stop()
  fs.rmSync(DIR, { recursive: true, force: true })
}
process.exit(done().fail ? 1 : 0)
