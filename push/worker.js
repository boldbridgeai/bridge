// Bridge AI's notification service (push.boldbridge.ai): a Cloudflare Worker, run once by the
// project, that passes a notification from someone's computer to their iPhone or Android phone while
// the Bridge AI app is closed. Apple and Google take one only from the app's own developer keys,
// which can't be on people's computers, so they're here.
//
// It can't read what it passes on: the computer seals each notification to a key the phone made
// (Web Push's own encryption, RFC 8291, server/webpush.js), and the phone opens it. What Apple and
// Google get from here is those sealed bytes and "Open Bridge AI to see what's new", which shows
// only if the phone can't open them.
//
// It keeps nothing. To the computer it's one more Web Push service, with an address for each phone:
// that address *is* the phone's token with Apple or Google, sealed with a key only this Worker has,
// along with the one computer that may send to it. So there's no list of phones anywhere, an address
// says nothing to anyone who has it, and one that got out is no use without that computer's own key,
// which signs each message (VAPID, RFC 8292).
//
//   POST /v1/address       the phone's app: { platform: 'ios' | 'android', token, key, sandbox? }
//                          key: the computer's own public key (GET /api/push/key there); sandbox: a
//                          build run from Xcode. Answers { endpoint, max }: max, the most bytes of
//                          a notification before it's sealed (Apple's and Google's 4 KB, less the rest)
//   POST /v1/send/<...>    the computer: a Web Push message (aes128gcm). 201: passed on. 404 or 410:
//                          that phone is gone, forget it. 401, 403: not that computer's. 413, 429
//   GET  /v1/health        what's set up (never the keys)
//
// PUSH_OFF stops it. README.md has the rest.
const enc = new TextEncoder()
const dec = new TextDecoder()
const subtle = globalThis.crypto.subtle

// Apple's limit is 4096 bytes for the whole message, Google's the same for its data. The sealed bytes
// go in base64url (4 for every 3), with about 200 of the rest around them.
const MAX_SEALED = 2850
export const MAX_PLAIN = 2700 // (sealing adds 103: a salt, a key and a tag)
const ALERT = { title: 'Bridge AI', body: 'Open Bridge AI to see what\'s new' }
const MAX_TTL = 24 * 3600

export const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
export const unb64u = (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0))
const said = (status, body, headers = {}) => new Response(body == null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers } })
const no = (status, error, headers) => said(status, { error }, headers)

// ---------- addresses ----------
// AES-256-GCM under a key from PUSH_SECRET: { p: platform, t: token, k: the computer's key, s: sandbox }.
let addressKey = null // { secret, key }
async function keyFor(secret) {
  if (addressKey?.secret === secret) return addressKey.key
  const base = await subtle.importKey('raw', enc.encode(secret), 'HKDF', false, ['deriveKey'])
  const key = await subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: enc.encode('bridge push address v1') }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  addressKey = { secret, key }
  return key
}
async function sealAddress(env, a) {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12))
  const c = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, await keyFor(env.PUSH_SECRET), enc.encode(JSON.stringify(a))))
  const out = new Uint8Array(12 + c.length)
  out.set(iv)
  out.set(c, 12)
  return b64u(out)
}
async function openAddress(env, s) {
  try {
    const b = unb64u(s)
    return JSON.parse(dec.decode(await subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12) }, await keyFor(env.PUSH_SECRET), b.subarray(12))))
  } catch { return null }
}

// ---------- the computer's signature ----------
const P256 = { name: 'ECDSA', namedCurve: 'P-256' }
const computerKey = (k) => (/^[\w-]{87}$/.test(k || '') ? subtle.importKey('raw', unb64u(k), P256, false, ['verify']).catch(() => null) : null)
// "vapid t=<token>, k=<key>": signed by the key this address is for, for this service, and not past
// its time (a day at most, RFC 8292).
async function signedBy(header, want, origin) {
  const m = /^vapid\s+(.*)$/i.exec(header || '')
  const parts = Object.fromEntries((m?.[1] || '').split(',').map((x) => x.trim().split(/=(.*)/s).slice(0, 2)))
  const [head, claims, sig] = String(parts.t || '').split('.')
  if (!head || !claims || !sig) return 401
  if (parts.k !== want) return 403
  try {
    if (JSON.parse(dec.decode(unb64u(head))).alg !== 'ES256') return 401
    const key = await computerKey(want)
    if (!key || !(await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, unb64u(sig), enc.encode(`${head}.${claims}`)))) return 401
    const c = JSON.parse(dec.decode(unb64u(claims)))
    const now = Date.now() / 1000
    if (c.aud !== origin || !(c.exp > now) || c.exp > now + MAX_TTL + 300) return 401
    return 0
  } catch { return 401 }
}

// ---------- Apple ----------
const pem = (s) => unb64u(String(s).replace(/-----[^-]+-----/g, '').replace(/\\n/g, '').replace(/\s+/g, '').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''))
const jwt = async (head, claims, alg, key) => {
  const body = `${b64u(enc.encode(JSON.stringify(head)))}.${b64u(enc.encode(JSON.stringify(claims)))}`
  return `${body}.${b64u(await subtle.sign(alg, key, enc.encode(body)))}`
}
// Apple takes a token for an hour, and turns away one made again more than every 20 minutes.
let apple = null // { kid, at, token }
async function appleToken(env) {
  const now = Math.floor(Date.now() / 1000)
  if (apple?.kid === env.APNS_KEY_ID && now - apple.at < 45 * 60) return apple.token
  const key = await subtle.importKey('pkcs8', pem(env.APNS_KEY), P256, false, ['sign'])
  apple = { kid: env.APNS_KEY_ID, at: now, token: await jwt({ alg: 'ES256', kid: env.APNS_KEY_ID }, { iss: env.APNS_TEAM_ID, iat: now }, { name: 'ECDSA', hash: 'SHA-256' }, key) }
  return apple.token
}
async function toApple(env, a, sealed, { ttl, urgent, topic }) {
  const host = a.s ? env.APNS_SANDBOX_URL || 'https://api.sandbox.push.apple.com' : env.APNS_URL || 'https://api.push.apple.com'
  const r = await fetch(`${host}/3/device/${a.t}`, {
    method: 'POST',
    headers: {
      authorization: `bearer ${await appleToken(env)}`,
      'apns-topic': env.APPLE_BUNDLE_ID,
      'apns-push-type': 'alert',
      'apns-priority': urgent ? '10' : '5',
      'apns-expiration': String(ttl ? Math.floor(Date.now() / 1000) + ttl : 0),
      ...(topic ? { 'apns-collapse-id': topic } : {}),
    },
    // mutable-content: the app's own extension (mobile/ios/Notify) opens b before it shows.
    body: JSON.stringify({ aps: { alert: ALERT, sound: 'default', 'mutable-content': 1 }, b: sealed }),
  })
  if (r.ok) return 201
  const why = await r.json().then((j) => j.reason, () => '')
  if (r.status === 410 || ['BadDeviceToken', 'DeviceTokenNotForTopic', 'Unregistered', 'ExpiredToken'].includes(why)) return 410
  if (r.status === 413 || r.status === 429) return r.status
  // (Its token turned away: another next time, though never within the 20 minutes Apple allows one in.)
  if (r.status === 403 && apple && Date.now() / 1000 - apple.at > 21 * 60) apple = null
  return 502
}

// ---------- Google ----------
let google = null // { email, until, token }
async function googleToken(env, sa) {
  const now = Math.floor(Date.now() / 1000)
  if (google?.email === sa.client_email && now < google.until) return google.token
  const url = env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token'
  const key = await subtle.importKey('pkcs8', pem(sa.private_key), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  const assertion = await jwt({ alg: 'RS256', typ: 'JWT' }, { iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }, 'RSASSA-PKCS1-v1_5', key)
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString() })
  if (!r.ok) throw new Error('Google turned the key away')
  const j = await r.json()
  google = { email: sa.client_email, until: now + Math.max(60, (Number(j.expires_in) || 3600) - 300), token: j.access_token }
  return google.token
}
async function toGoogle(env, a, sealed, { ttl, urgent }) {
  const sa = JSON.parse(env.FCM_SERVICE_ACCOUNT)
  const r = await fetch(`${env.FCM_URL || 'https://fcm.googleapis.com'}/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await googleToken(env, sa)}`, 'Content-Type': 'application/json' },
    // Data alone, no words of Google's to show: the app opens b and says it (BridgeMessages.kt).
    body: JSON.stringify({ message: { token: a.t, data: { b: sealed }, android: { priority: urgent ? 'HIGH' : 'NORMAL', ttl: `${ttl}s`, restricted_package_name: env.ANDROID_PACKAGE } } }),
  })
  if (r.ok) return 201
  const j = await r.json().catch(() => null)
  const code = j?.error?.details?.find((d) => d.errorCode)?.errorCode || j?.error?.status
  if (['UNREGISTERED', 'SENDER_ID_MISMATCH'].includes(code)) return 410
  if (r.status === 429) return 429
  if (r.status === 401) google = null
  return 502
}

// ---------- requests ----------
const ready = {
  ios: (env) => !!(env.APNS_KEY && env.APNS_KEY_ID && env.APNS_TEAM_ID && env.APPLE_BUNDLE_ID),
  android: (env) => !!(env.FCM_SERVICE_ACCOUNT && env.ANDROID_PACKAGE),
}
const TOKEN = { ios: /^[0-9a-f]{64,200}$/i, android: /^[\w:.-]{32,1024}$/ }
const limited = async (limiter, key) => (limiter ? !(await limiter.limit({ key })).success : false)
const nameOf = async (s) => b64u((await subtle.digest('SHA-256', enc.encode(s))).slice(0, 16))
// Who's asking, as a name only this Worker could make, so an IP address goes nowhere, not even to the
// limiter. Many share one (an office, a mobile network), so its limits are wide.
// By the network for IPv6 (its first half: one home has the whole other half to pick from).
export function networkOf(ip) {
  const s = String(ip || '').split('%')[0].toLowerCase()
  if (!s.includes(':')) return s
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(s)
  if (v4) return v4[1]
  const [a, b] = s.split('::')
  const head = a ? a.split(':') : []
  const tail = b ? b.split(':') : []
  const all = b === undefined ? head : [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail]
  return `${all.slice(0, 4).map((x) => (parseInt(x, 16) || 0).toString(16)).join(':')}::/64`
}
const from = async (req, env) => nameOf(`${env.PUSH_SECRET}:${networkOf(req.headers.get('cf-connecting-ip'))}`)
const SLOW = [429, 'Too many at once', { 'Retry-After': '60' }]
// A body no bigger than it may be, however long it says it is.
async function bytesOf(req, max) {
  if (Number(req.headers.get('content-length')) > max) return null
  const parts = []
  let n = 0
  const reader = req.body?.getReader()
  while (reader) {
    const { done, value } = await reader.read()
    if (done) break
    n += value.byteLength
    if (n > max) { await reader.cancel().catch(() => {}); return null }
    parts.push(value)
  }
  const out = new Uint8Array(n)
  let o = 0
  for (const p of parts) { out.set(p, o); o += p.byteLength }
  return out
}

async function address(req, env, origin) {
  if (await limited(env.CALLER_ADDRESSES, await from(req, env))) return no(...SLOW)
  const raw = await bytesOf(req, 4096)
  if (!raw) return no(413, 'Too big')
  let m
  try { m = JSON.parse(dec.decode(raw)) } catch { return no(400, 'Not JSON') }
  const platform = m?.platform
  if (!Object.hasOwn(TOKEN, String(platform)) || typeof m.token !== 'string' || !TOKEN[platform].test(m.token)) return no(400, 'Not a phone\'s token')
  if (typeof m.key !== 'string' || !(await computerKey(m.key))) return no(400, 'Not a computer\'s key')
  if (!ready[platform](env)) return no(503, 'Notifications aren\'t on for this kind of phone yet')
  if (platform === 'ios' && m.sandbox === true && !env.APNS_SANDBOX) return no(503, 'Builds run from Xcode get no notifications here')
  if (await limited(env.ADDRESSES, await nameOf(m.token))
    // (For one computer, by who's asking: its key isn't a secret, and a stranger can't use it up for others.)
    || await limited(env.ADDRESSES, `${(await from(req, env)).slice(0, 11)}${(await nameOf(m.key)).slice(0, 11)}`)) return no(...SLOW)
  const sealed = await sealAddress(env, { p: platform, t: m.token, k: m.key, ...(platform === 'ios' && m.sandbox === true ? { s: 1 } : {}) })
  return said(200, { endpoint: `${origin}/v1/send/${sealed}`, max: MAX_PLAIN })
}

async function send(req, env, origin, sealedAddress) {
  if (await limited(env.CALLER_SENDS, await from(req, env))) return no(...SLOW)
  const a = await openAddress(env, sealedAddress)
  if (!a || !Object.hasOwn(ready, a.p)) return no(410, 'No phone here')
  const bad = await signedBy(req.headers.get('authorization'), a.k, origin)
  if (bad) return no(bad, bad === 403 ? 'Not the computer this address is for' : 'Not signed for this service')
  if ((req.headers.get('content-encoding') || '').toLowerCase() !== 'aes128gcm') return no(415, 'Only sealed messages (aes128gcm)')
  if (await limited(env.SENDS, await nameOf(a.t)) || await limited(env.COMPUTER_SENDS, await nameOf(a.k))) return no(...SLOW)
  if (a.s && !env.APNS_SANDBOX) return no(410, 'No phone here')
  const body = await bytesOf(req, MAX_SEALED)
  if (!body) return no(413, 'Too big')
  if (body.byteLength < 104) return no(400, 'Not a sealed message')
  if (!ready[a.p](env)) return no(503, 'Notifications aren\'t on for this kind of phone')
  const ttl = Math.min(MAX_TTL, Math.max(0, Math.floor(Number(req.headers.get('ttl')) || 0)))
  const urgency = (req.headers.get('urgency') || 'normal').toLowerCase()
  const topic = /^[\w-]{1,32}$/.test(req.headers.get('topic') || '') ? req.headers.get('topic') : null
  let status
  try { status = await (a.p === 'ios' ? toApple : toGoogle)(env, a, b64u(body), { ttl, urgent: !/^(very-)?low$/.test(urgency), topic }) } catch { status = 502 }
  if (status === 201) return said(201, null)
  return no(status, { 410: 'That phone is gone', 413: 'Too big', 429: 'Too many for that phone' }[status] || `${a.p === 'ios' ? 'Apple' : 'Google'} didn't take it`)
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url)
    const origin = env.PUSH_ORIGIN || url.origin
    const off = env.PUSH_OFF && env.PUSH_OFF !== '0'
    if (req.method === 'GET' && url.pathname === '/v1/health') return said(200, { ok: !off && !!env.PUSH_SECRET, ios: ready.ios(env), android: ready.android(env) })
    if (req.method === 'GET' && url.pathname === '/') return Response.redirect('https://boldbridge.ai', 302)
    if (req.method !== 'POST') return no(404, 'Not found')
    if (off) return no(503, env.PUSH_OFF === '1' ? 'Notifications are stopped for now' : String(env.PUSH_OFF), { 'Retry-After': '3600' })
    // (Never 410 for want of the secret: computers would forget their phones.)
    if (!env.PUSH_SECRET) return no(500, 'Not set up')
    if (url.pathname === '/v1/address') return address(req, env, origin)
    const to = /^\/v1\/send\/([\w-]{40,3000})$/.exec(url.pathname)
    return to ? send(req, env, origin, to[1]) : no(404, 'Not found')
  },
}
// (For the tests: tokens kept between requests, let go.)
export const forgetTokens = () => { apple = null; google = null; addressKey = null }
