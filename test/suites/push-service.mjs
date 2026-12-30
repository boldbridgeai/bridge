// Bridge AI's notification service (push/worker.js), run in Node with stand-ins for Apple and Google,
// and the computer's own sending (server/webpush.js, push.js) to it, sealed for real:
//   A phone's address says nothing of its token, works only for the computer it was made for (another
//   computer's key, a signature for somewhere else, one past its time and none at all are turned away),
//   and one that was changed is gone. What reaches Apple and Google is the sealed bytes and nothing of
//   the notification: no agent, question, computer or button. The phone opens them (RFC 8291).
//   Apple's word that a phone is gone reaches the computer as 410, a full queue as 429, and its own
//   trouble as neither, so no phone is forgotten for it. Its key signs a token as Apple asks, once.
//   Too big, not sealed, too often, stopped (PUSH_OFF) and not set up each say so.
//   The computer fits a note to what a phone app holds: buttons go before a word is cut.
import crypto from 'node:crypto'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawnSync } from 'node:child_process'
import { checks, ROOT, TEST } from '../lib/harness.mjs'
import worker, { forgetTokens, MAX_PLAIN, networkOf } from '../../push/worker.js'
import * as webpush from '../../server/webpush.js'
import { fit } from '../../server/push.js'

const { ok, done } = checks('push-service')
const body = (req) => new Promise((r) => { const p = []; req.on('data', (c) => p.push(c)); req.on('end', () => r(Buffer.concat(p))) })
const serve = (fn) => new Promise((r) => { const s = http.createServer(fn); s.listen(0, '127.0.0.1', () => r({ url: `http://127.0.0.1:${s.address().port}`, close: () => s.close() })) })
const pkcs8 = (k) => k.export({ type: 'pkcs8', format: 'pem' })

// Apple and Google, stood in for: what came, and what to answer.
const got = []
let answer = [200, {}]
const apple = await serve(async (req, res) => { got.push({ to: 'apple', url: req.url, h: req.headers, body: JSON.parse(await body(req)) }); res.writeHead(answer[0], { 'Content-Type': 'application/json' }); res.end(answer[0] === 200 ? '' : JSON.stringify(answer[1])) })
let tokens = 0
const google = await serve(async (req, res) => {
  const raw = await body(req)
  res.setHeader('Content-Type', 'application/json')
  if (req.url === '/token') { tokens++; got.push({ to: 'token', body: new URLSearchParams(String(raw)) }); return res.end(JSON.stringify({ access_token: 'made-up', expires_in: 3600 })) }
  got.push({ to: 'google', url: req.url, h: req.headers, body: JSON.parse(raw) })
  res.writeHead(answer[0]); res.end(JSON.stringify(answer[1]))
})
const applePair = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' })
const googlePair = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
const base = {
  PUSH_SECRET: crypto.randomBytes(32).toString('hex'), APPLE_BUNDLE_ID: 'dev.bridge-ai.phone', APNS_TEAM_ID: 'TEAM123456', ANDROID_PACKAGE: 'dev.bridgeai.phone',
  APNS_KEY: pkcs8(applePair.privateKey), APNS_KEY_ID: 'KEY1234567', APNS_URL: apple.url, APNS_SANDBOX_URL: `${apple.url}/sandbox`, APNS_SANDBOX: '1',
  FCM_SERVICE_ACCOUNT: JSON.stringify({ project_id: 'bridge-test', client_email: 'push@example.com', private_key: pkcs8(googlePair.privateKey) }), FCM_URL: google.url, GOOGLE_TOKEN_URL: `${google.url}/token`,
}
let env = { ...base }
const service = await serve(async (req, res) => {
  const raw = await body(req)
  const r = await worker.fetch(new Request(`${service.url}${req.url}`, { method: req.method, headers: req.headers, ...(raw.length ? { body: raw } : {}) }), env)
  res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer()))
})

// A phone's own keys for one computer, and what it does with a message (RFC 8291, 8188).
const phone = () => { const e = crypto.createECDH('prime256v1'); e.generateKeys(); const auth = crypto.randomBytes(16); return { e, auth, keys: { p256dh: e.getPublicKey('base64url'), auth: auth.toString('base64url') } } }
const hkdf = (salt, ikm, info, n) => Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, n))
function opened(p, sealed) {
  const b = Buffer.from(sealed, 'base64url')
  const salt = b.subarray(0, 16)
  const as = b.subarray(21, 21 + b[20])
  const c = b.subarray(21 + b[20])
  const ikm = hkdf(p.auth, p.e.computeSecret(as), Buffer.concat([Buffer.from('WebPush: info\0'), p.e.getPublicKey(), as]), 32)
  const d = crypto.createDecipheriv('aes-128-gcm', hkdf(salt, ikm, 'Content-Encoding: aes128gcm\0', 16), hkdf(salt, ikm, 'Content-Encoding: nonce\0', 12))
  d.setAuthTag(c.subarray(-16))
  const t = Buffer.concat([d.update(c.subarray(0, -16)), d.final()])
  return String(t.subarray(0, t.lastIndexOf(2)))
}
const address = (m) => fetch(`${service.url}/v1/address`, { method: 'POST', body: JSON.stringify(m) }).then(async (r) => ({ status: r.status, ...(await r.json()) }))
const why = async (fn) => { try { return (await fn()).statusCode } catch (e) { return e.statusCode || e.message } }

try {
  const mine = webpush.generateVAPIDKeys()
  const other = webpush.generateVAPIDKeys()
  const subject = 'https://example.com'
  const token = crypto.randomBytes(32).toString('hex')
  const p = phone()
  const a = await address({ platform: 'ios', token, key: mine.publicKey })
  const again = await address({ platform: 'ios', token, key: mine.publicKey })
  ok(a.status === 200 && a.endpoint.startsWith(`${service.url}/v1/send/`) && a.max === MAX_PLAIN, 'a phone gets an address to give its computer, and how much a notification may hold', a)
  const inIt = Buffer.from(a.endpoint.split('/').pop(), 'base64url')
  ok(!a.endpoint.includes(token) && !inIt.includes(token) && !inIt.includes(Buffer.from(token, 'hex')) && a.endpoint !== again.endpoint, 'the address says nothing of its token, and two of the same phone don\'t look alike')

  // The computer's own sending, with a note as notify.js makes one.
  const note = { title: 'Release notes needs you', body: 'Do you want to proceed?\nrm -rf build', url: '/?agent=w1%3Ap3&ask=1&inbox=1', tag: 'agent-w1:p3', kind: 'needs-you', actions: [{ action: 'a0', title: 'Yes', token: 'secret-token-yes' }, { action: 'a1', title: 'No', token: 'secret-token-no' }] }
  const sub = { endpoint: a.endpoint, keys: p.keys }
  const send = (o = {}) => webpush.sendNotification(o.sub || sub, o.text || JSON.stringify(note), { vapidDetails: { subject, ...(o.as || mine) }, TTL: 3600, urgency: 'high', topic: 'abc_DEF-123' })
  const sent = await why(send)
  const g = got.at(-1)
  ok(sent === 201 && g?.url === `/3/device/${token}`, 'a sealed notification from that computer reaches Apple, for that phone', { sent, url: g?.url })
  ok(g.h['apns-topic'] === 'dev.bridge-ai.phone' && g.h['apns-push-type'] === 'alert' && g.h['apns-priority'] === '10' && g.h['apns-collapse-id'] === 'abc_DEF-123' && Math.abs(Number(g.h['apns-expiration']) - Date.now() / 1000 - 3600) < 30, 'as Apple asks: the app, an alert, at once, in place of the last about it, for an hour', g.h)
  ok(g.body.aps['mutable-content'] === 1 && Object.keys(g.body).join() === 'aps,b' && Object.keys(g.body.aps).sort().join() === 'alert,mutable-content,sound', 'the phone\'s own extension opens it before it shows', g.body.aps)
  const all = JSON.stringify([g.url, g.h, g.body]) + Buffer.from(g.body.b, 'base64url').toString('latin1')
  ok(!['Release notes', 'proceed', 'rm -rf', 'agent-w1', 'w1%3Ap3', 'secret-token', 'needs-you', 'actions'].some((w) => all.includes(w)), 'and nothing of it is there for Apple or the service to read: not the agent, the question, the command or its buttons')
  ok(opened(p, g.body.b) === JSON.stringify(note), 'the phone opens it, whole')
  const [h, c, s] = g.h.authorization.replace('bearer ', '').split('.')
  const claims = JSON.parse(Buffer.from(c, 'base64url'))
  ok(crypto.verify('sha256', Buffer.from(`${h}.${c}`), { key: applePair.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')) && JSON.parse(Buffer.from(h, 'base64url')).kid === 'KEY1234567' && claims.iss === 'TEAM123456', 'signed with the app\'s own push key', claims)
  await send()
  ok(got.at(-1).h.authorization === g.h.authorization, 'with one token for the hour, not one each time (Apple turns that away)')

  // Who may send.
  const before = got.length
  ok(await why(() => send({ as: other })) === 403, 'another computer can\'t send to it')
  const elsewhere = await fetch(a.endpoint, { method: 'POST', headers: { TTL: '60', 'Content-Encoding': 'aes128gcm', Authorization: webpush.vapid('https://push.example.com/x', { subject, ...mine }) }, body: webpush.encrypt(p.keys.p256dh, p.keys.auth, '{}') })
  const none = await fetch(a.endpoint, { method: 'POST', headers: { TTL: '60', 'Content-Encoding': 'aes128gcm' }, body: webpush.encrypt(p.keys.p256dh, p.keys.auth, '{}') })
  ok(elsewhere.status === 401 && none.status === 401, 'nor a signature made for another service, nor none', [elsewhere.status, none.status])
  const signed = (cl, alg = 'ES256') => { const x = [{ typ: 'JWT', alg }, cl].map((o) => Buffer.from(JSON.stringify(o)).toString('base64url')).join('.'); const pub = Buffer.from(mine.publicKey, 'base64url'); const key = crypto.createPrivateKey({ key: { kty: 'EC', crv: 'P-256', d: mine.privateKey, x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') }, format: 'jwk' }); return `vapid t=${x}.${crypto.sign('sha256', Buffer.from(x), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}, k=${mine.publicKey}` }
  const as = async (Authorization) => (await fetch(a.endpoint, { method: 'POST', headers: { TTL: '60', 'Content-Encoding': 'aes128gcm', Authorization }, body: webpush.encrypt(p.keys.p256dh, p.keys.auth, '{}') })).status
  const now = Math.floor(Date.now() / 1000)
  ok(await as(signed({ aud: service.url, exp: now - 5 })) === 401 && await as(signed({ aud: service.url, exp: now + 3 * 86400 })) === 401 && await as(signed({ aud: service.url })) === 401 && await as(signed({ aud: service.url, exp: now + 60 }, 'none')) === 401 && await as(signed({ aud: service.url, exp: now + 60 })) === 201, 'nor one past its time, good for days, with no time, or of another kind; a good one goes')
  const flip = a.endpoint.slice(0, -3) + (a.endpoint.at(-3) === 'A' ? 'B' : 'A') + a.endpoint.slice(-2)
  ok(await why(() => send({ sub: { ...sub, endpoint: flip } })) === 410, 'an address that was changed is no address')
  ok(got.length === before + 1, 'none of those reached Apple but the good one', got.length - before)

  // What Apple says back.
  const says = async (st, reason) => { answer = [st, { reason }]; const r = await why(send); answer = [200, {}]; return r }
  ok(await says(410, 'Unregistered') === 410 && await says(400, 'BadDeviceToken') === 410 && await says(400, 'DeviceTokenNotForTopic') === 410, 'a phone that\'s gone is gone for the computer too (410)')
  ok(await says(429, 'TooManyRequests') === 429 && await says(500, 'InternalServerError') === 502 && await says(403, 'InvalidProviderToken') === 502 && await says(400, 'BadTopic') === 502, 'Apple\'s own trouble, or ours with it, never reads as a phone that\'s gone', '')
  await send()
  const soon = got.at(-1).h.authorization
  const real = Date.now
  Date.now = () => real() + 22 * 60 * 1000
  await says(403, 'ExpiredProviderToken')
  await send()
  Date.now = real
  ok(soon === g.h.authorization && got.at(-1).h.authorization !== soon, 'a token Apple turned away is made again, though never within the 20 minutes Apple allows one in')
  forgetTokens()
  const box = await address({ platform: 'ios', token, key: mine.publicKey, sandbox: true })
  await send({ sub: { ...sub, endpoint: box.endpoint } })
  ok(got.at(-1).url === `/sandbox/3/device/${token}`, 'a build run from Xcode goes through Apple\'s sandbox')

  // Google.
  const ftoken = `dGVzdA:APA91b${crypto.randomBytes(90).toString('base64url')}`
  const q = phone()
  const d = await address({ platform: 'android', token: ftoken, key: mine.publicKey })
  const dsub = { endpoint: d.endpoint, keys: q.keys }
  const st = await why(() => send({ sub: dsub }))
  const m = got.at(-1)
  ok(st === 201 && m.to === 'google' && m.url === '/v1/projects/bridge-test/messages:send' && m.h.authorization === 'Bearer made-up' && m.body.message.token === ftoken, 'an Android phone\'s goes to Google', { st, url: m.url })
  ok(m.body.message.android.priority === 'HIGH' && m.body.message.android.ttl === '3600s' && !m.body.message.notification && Object.keys(m.body.message.data).join() === 'b' && opened(q, m.body.message.data.b) === JSON.stringify(note), 'as data alone, sealed, at once, which that phone opens', m.body.message.android)
  await send({ sub: dsub })
  const t = got.find((x) => x.to === 'token').body.get('assertion').split('.')
  ok(tokens === 1 && crypto.verify('sha256', Buffer.from(`${t[0]}.${t[1]}`), googlePair.publicKey, Buffer.from(t[2], 'base64url')) && /firebase\.messaging$/.test(JSON.parse(Buffer.from(t[1], 'base64url')).scope), 'with one of Google\'s tokens for the hour, asked for with the project\'s key, for messages alone', tokens)
  answer = [404, { error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }]
  const goneThere = await why(() => send({ sub: dsub }))
  answer = [404, { error: { status: 'NOT_FOUND' } }]
  const lost = await why(() => send({ sub: dsub }))
  answer = [200, {}]
  ok(goneThere === 410 && lost === 502, 'the app gone from that phone is 410; a project Google can\'t find isn\'t', { goneThere, lost })

  // What isn't taken.
  const bad = await Promise.all([{ platform: 'web', token, key: mine.publicKey }, { platform: '__proto__', token, key: mine.publicKey }, { platform: 'ios', token: '../../x', key: mine.publicKey }, { platform: 'ios', token, key: 'x' }, { platform: 'ios', token, key: Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 7)]).toString('base64url') }, null].map(address))
  ok(bad.every((x) => x.status === 400 && x.error), 'an address is only for a phone\'s token and a computer\'s key', bad.map((x) => x.status))
  ok(await why(() => send({ text: 'x'.repeat(MAX_PLAIN) })) === 201 && Buffer.byteLength(JSON.stringify(got.at(-1).body)) <= 4096, `${MAX_PLAIN} bytes go, within Apple's 4096 in all`, Buffer.byteLength(JSON.stringify(got.at(-1).body)))
  ok(await why(() => send({ text: 'x'.repeat(MAX_PLAIN + 200) })) === 413, 'more is turned away, not cut')
  const clear = await fetch(a.endpoint, { method: 'POST', headers: { TTL: '60', Authorization: webpush.vapid(a.endpoint, { subject, ...mine }) }, body: 'Hello there, in the clear' })
  ok(clear.status === 415, 'nor anything not sealed')
  let n = 0
  env = { ...base, SENDS: { limit: async () => ({ success: ++n <= 2 }) } }
  ok([await why(send), await why(send), await why(send)].join() === '201,201,429', 'too many for one phone wait')
  // A stranger with their own key and phones that aren't any: by whoever's asking, before anything else.
  const seen = []
  const counting = (name, most) => { const by = new Map(); return { limit: async ({ key }) => { seen.push([name, key]); by.set(key, (by.get(key) || 0) + 1); return { success: by.get(key) <= most } } } }
  env = { ...base, CALLER_ADDRESSES: counting('ca', 5), CALLER_SENDS: counting('cs', 3), COMPUTER_SENDS: counting('k', 2) }
  const many = await Promise.all(Array.from({ length: 12 }, () => address({ platform: 'ios', token: crypto.randomBytes(32).toString('hex'), key: mine.publicKey })))
  ok(many.filter((x) => x.status === 200).length === 5 && many.filter((x) => x.status === 429).length === 7, 'too many phones from one place wait, however many they say they are')
  const at0 = got.length
  const st2 = [await why(send), await why(send), await why(send), await why(send)]
  ok(st2.join() === '201,201,429,429' && got.length === at0 + 2 && seen.filter(([k]) => k === 'k').length === 3, 'and so do too many from one computer, or one place', { st2, reached: got.length - at0 })
  ok(seen.length > 0 && seen.every(([, k]) => /^[\w-]{22}$/.test(k)), 'the limits know nobody by an IP address, a token or a key')
  ok(new Set(['2001:db8:1:2::1', '2001:db8:1:2:ffff:1:2:3', '2001:0db8:0001:0002::9'].map(networkOf)).size === 1 && networkOf('2001:db8:1:3::1') !== networkOf('2001:db8:1:2::1') && networkOf('::1') === '0:0:0:0::/64' && networkOf('::ffff:192.0.2.7') === '192.0.2.7' && networkOf('192.0.2.7') === '192.0.2.7', 'one home is one caller, whichever of its IPv6 addresses it uses', networkOf('2001:db8:1:2::1'))
  env = { ...base, APNS_SANDBOX: '' }
  ok((await address({ platform: 'ios', token, key: mine.publicKey, sandbox: true })).status === 503 && await why(() => send({ sub: { ...sub, endpoint: box.endpoint } })) === 410, 'and in the open, a build run from Xcode gets none')
  env = { ...base, PUSH_OFF: '1' }
  const off = await why(send)
  env = { ...base, PUSH_SECRET: '' }
  const unset = await why(send)
  env = { ...base, APNS_KEY: '' }
  const noKey = await why(send)
  const noAddress = await address({ platform: 'ios', token, key: mine.publicKey })
  const health = await fetch(`${service.url}/v1/health`).then((r) => r.json())
  env = { ...base }
  ok(off === 503 && unset === 500 && noKey === 503 && noAddress.status === 503, 'stopped, or not set up, it says so, and no computer forgets a phone for it', { off, unset, noKey, noAddress: noAddress.status })
  ok(health.ios === false && health.android === true && !JSON.stringify(health).includes('KEY'), 'and /v1/health says which phones it\'s set up for', health)
  forgetTokens()

  // ---------- The computer fits a note to it (server/push.js) ----------
  const small = fit(note, MAX_PLAIN)
  ok(small === note, 'a note that fits goes as it is, buttons and all')
  const long = fit({ ...note, body: '長い質問です。'.repeat(400) }, MAX_PLAIN)
  ok(Buffer.byteLength(JSON.stringify(long)) <= MAX_PLAIN && !long.actions && long.body.endsWith('…') && long.body.length > 500 && !long.body.includes('\ufffd') && long.url === note.url, 'one too long is cut between letters, and has no Yes under words it doesn\'t all show', { bytes: Buffer.byteLength(JSON.stringify(long)), letters: long.body.length })
  const wide = fit({ ...note, body: 'x'.repeat(2300), actions: note.actions.map((x) => ({ ...x, token: 't'.repeat(300) })) }, MAX_PLAIN)
  ok(!wide.actions && wide.body.length === 2300, 'its buttons go before any of its words', wide.body.length)
  ok(fit({ ...note, body: 'x'.repeat(9000) }, null).body.length === 9000, 'a browser\'s own subscription is as it was')

  // One removed, or turned on, while a notification is on its way: as it's left, not as it was before.
  // (In a data folder of its own.)
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-push-'))
  const race = `
    import http from 'node:http'
    import * as push from '${path.join(ROOT, 'server', 'push.js')}'
    import crypto from 'node:crypto'
    const e = crypto.createECDH('prime256v1'); e.generateKeys()
    const keys = { p256dh: e.getPublicKey('base64url'), auth: crypto.randomBytes(16).toString('base64url') }
    const went = []
    const s = http.createServer((q, r) => { q.resume(); q.on('end', () => { went.push(q.url); setTimeout(() => { r.writeHead(q.url.includes('gone') ? 410 : 201); r.end() }, 400) }) })
    await new Promise((r) => s.listen(0, '127.0.0.1', r))
    const on = (name, device) => push.subscribe({ endpoint: 'http://127.0.0.1:' + s.address().port + '/v1/send/' + 'a'.repeat(40) + name, keys, max: 2700 }, name, false, device)
    on('one', 'phone-1'); on('two', 'phone-2'); const g = on('gone', 'phone-3')
    const going = push.channel.send({ title: 'x', body: 'y' })
    await new Promise((r) => setTimeout(r, 150))
    push.forgetDevice('phone-1'); on('new', 'phone-4')
    const r = await going
    const left = push.devices().map((d) => d.label + (d.lastOk ? '+' : ''))
    const again = [push.mayRenew(g.id, 'phone-3'), push.mayRenew(g.id, 'phone-2')]
    push.forgetDevice('phone-3')
    // Removed here, then the app gives a new address by itself; then turned on there again.
    push.unsubscribe({ id: push.devices().find((d) => d.label === 'two').id })
    let refused = null
    const sub = (n) => ({ endpoint: 'http://127.0.0.1:' + s.address().port + '/v1/send/' + 'b'.repeat(40) + n, keys, max: 2700 })
    try { push.subscribe(sub('two2'), 'two', false, 'phone-2', { auto: true }) } catch (e) { refused = e.code }
    push.subscribe(sub('two3'), 'two', false, 'phone-2')
    push.subscribe(sub('two4'), 'two', false, 'phone-2', { auto: true })
    const back = push.devices().filter((d) => d.label === 'two').length
    console.log(JSON.stringify({ r, went: went.length, left, again, after: push.mayRenew(g.id, 'phone-3'), refused, back }))
    process.exit(0)`
  const ran = spawnSync(process.execPath, ['--input-type=module', '-e', race], { encoding: 'utf8', env: { ...process.env, BRIDGE_HOME: home, BRIDGE_TEST_PUSH_LOCAL: '1', BRIDGE_TEST_PUSH: '' }, timeout: 20000 })
  fs.rmSync(home, { recursive: true, force: true })
  const w = JSON.parse(ran.stdout || '{}')
  ok(w.went === 3 && w.left?.join() === 'two+,new', 'a phone removed while a notification is on its way stays removed, and one turned on stays on', ran.stdout || ran.stderr)
  ok(w.again?.join() === 'true,false' && w.after === false, 'one whose address the service no longer takes may have another, that phone alone, until it\'s removed', w)

  ok(w.refused === 'removed' && w.back === 1, 'a phone you removed doesn\'t come back by itself, only turned on there again', w)

  // The same message, for the apps' own code to open (mobile/: PushOpen.swift, PushOpen.kt), and the RFC's.
  const v = JSON.parse(fs.readFileSync(path.join(TEST, 'fixtures', 'push-vectors.json'), 'utf8'))
  ok(v.every((x) => { const e = crypto.createECDH('prime256v1'); e.setPrivateKey(Buffer.from(x.priv, 'base64url')); const b = Buffer.from(x.sealed, 'base64url'); const pt = { e, auth: Buffer.from(x.auth, 'base64url') }; try { return opened(pt, b) === x.text && !x.bad } catch { return !!x.bad } }) && v.filter((x) => x.bad).length === 1 && v.length === 4, 'the messages the phone apps\' tests open are right here too', v.map((x) => x.name))
  ok(fs.readFileSync(path.join(ROOT, 'push', 'wrangler.toml'), 'utf8').includes('enabled = false') && !/console\./.test(fs.readFileSync(path.join(ROOT, 'push', 'worker.js'), 'utf8')), 'and the service logs nothing')
} finally {
  service.close(); apple.close(); google.close()
}
done()
