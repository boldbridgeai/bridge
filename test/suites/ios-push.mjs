// Notifications in the iPhone app (mobile/ios: Push, Notify, BridgeAI/PushCenter.swift).
//   On a Mac with Swift, the app's own code, built here and run: it opens what a computer sealed (the
//   RFC's example, Bridge AI's own, other alphabets) and nothing that was changed, cut short or sealed
//   for another; takes from a notification only what one needs, a place in Bridge AI and never another
//   site's; and answers a button over the encrypted link by itself, through a real relay to a real Bridge
//   AI, with the pairing the page made: a computer with another key, one that's offline and a phone it
//   removed are each refused.
//   From its files, anywhere: the extension is one, shares the App Group and can't reach the pairings; a
//   button that lets something happen needs the phone unlocked; the page's frame asks only for the
//   computer showing; and what the page, the app and the service call things agree.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { checks, startKit, startRelay, until, ROOT, TEST, OUT, IS_MAC } from '../lib/harness.mjs'
import { linkAs } from '../lib/linkclient.mjs'
import { newKey } from '../../relay/web/link.js'
import { encrypt } from '../../server/webpush.js'

const { ok, done } = checks('ios-push')
const IOS = path.join(ROOT, 'mobile', 'ios')
const read = (...p) => fs.readFileSync(path.join(...p), 'utf8')
const code = (...p) => read(...p).replace(/\/\/.*$/gm, '')

// ---------- From its files ----------
const yml = read(IOS, 'project.yml')
const target = (t) => yml.split(/^ {2}(?=\w[\w-]*:\s*$)/m).find((b) => b.startsWith(`${t}:`)) || ''
const plist = read(IOS, 'Notify', 'Info.plist')
ok(/com\.apple\.usernotifications\.service/.test(plist) && /\$\(PRODUCT_MODULE_NAME\)\.NotificationService/.test(plist) && /class NotificationService: UNNotificationServiceExtension/.test(read(IOS, 'Notify', 'NotificationService.swift')), 'the extension that opens notifications is one, by the name its plist gives')
ok(/- target: Notify\s+embed: true/.test(target('BridgeAI')) && /PRODUCT_BUNDLE_IDENTIFIER: dev\.bridge-ai\.phone\.notify\n/.test(target('Notify')) && /aps-environment: development/.test(target('BridgeAI')) && !/aps-environment/.test(target('Notify')), 'the app carries it, and the app alone may ask Apple for notifications')
const group = /static let group = "([^"]+)"/.exec(read(IOS, 'Push', 'PushKeys.swift'))?.[1]
ok(!!group && target('BridgeAI').includes(`- ${group}`) && target('Notify').includes(`- ${group}`), `both share the App Group its keys are in (${group})`)
const theirs = /sources:([\s\S]*?)entitlements:/.exec(target('Notify'))?.[1] || ''
ok(/path: Notify/.test(theirs) && /path: Push\s+excludes: \[ComputerLink\.swift\]/.test(theirs) && !/BridgeAI|Shared|Sharing/.test(theirs) && !/kSecAttrAccessGroup/.test(code(IOS, 'BridgeAI', 'Keychain.swift')) && !/URLSession/.test(code(IOS, 'Notify', 'NotificationService.swift') + code(IOS, 'Push', 'PushShown.swift') + code(IOS, 'Push', 'PushKeys.swift') + code(IOS, 'Push', 'PushOpen.swift') + code(IOS, 'Push', 'PushNote.swift')), 'the extension has neither the pairings nor the link to a computer, and asks nothing of the network')
ok(/ThisDeviceOnly/.test(code(IOS, 'Push', 'PushKeys.swift')) && !/kSecAttrSynchronizable/.test(code(IOS, 'Push', 'PushKeys.swift')), 'its keys stay on this phone: not in a backup, nor iCloud')
ok(/options: \$0\.safe \? \[\] : \[\.authenticationRequired\]/.test(read(IOS, 'Push', 'PushShown.swift')), 'a button that lets something happen needs the phone unlocked')
const web = read(IOS, 'BridgeAI', 'WebViewController.swift')
ok(/case "push": if !message\.frameInfo\.isMainFrame/.test(web) && /answer\(what, key: key, relay: relay, name: c\["name"\]/.test(web) && !/m\["relay"\]/.test(web), 'Bridge AI\'s frame turns them on for the computer showing, never one it names')
const pwa = read(ROOT, 'src', 'pwa.js')
ok(/iosApp\?\.push/.test(pwa) && /push: true/.test(web) && /'bridge-push'/.test(pwa) && /'bridge-push'/.test(web) && /bridgeOpenLink = /.test(read(ROOT, 'relay', 'web', 'shell.js')) && /bridgeOpenLink\(/.test(web), 'the page and the app call things the same')
const service = /return "(https:\/\/[^"]+)"/.exec(read(IOS, 'BridgeAI', 'PushCenter.swift'))?.[1]
ok(service && read(ROOT, 'push', 'wrangler.toml').includes(`pattern = "${new URL(service).hostname}"`) && read(ROOT, 'push', 'worker.js').includes('/v1/address'), `and the service's address is the one it's run at (${service})`)
const bundle = /APPLE_BUNDLE_ID = "([^"]+)"/.exec(read(ROOT, 'push', 'wrangler.toml'))?.[1]
ok(target('BridgeAI').includes(`PRODUCT_BUNDLE_IDENTIFIER: ${bundle}\n`), `which sends to this app (${bundle})`)

// ---------- Its own code, run ----------
const swiftc = IS_MAC ? spawnSync('xcrun', ['--find', 'swiftc'], { encoding: 'utf8' }) : null
if (swiftc?.status !== 0) {
  console.log('  (no Swift here: the app\'s own code isn\'t run)')
  done()
}
fs.mkdirSync(OUT, { recursive: true })
const bin = path.join(OUT, `push-check-${process.pid}`)
const built = spawnSync('xcrun', ['swiftc', '-parse-as-library', '-swift-version', '5', '-o', bin, ...['PushOpen', 'PushNote', 'ComputerLink'].map((f) => path.join(IOS, 'Push', `${f}.swift`)), path.join(TEST, 'fixtures', 'push-check.swift')], { encoding: 'utf8' })
ok(built.status === 0, 'the app\'s code for notifications builds on its own', built.stderr?.slice(0, 1500))
if (built.status !== 0) done()
const app = spawn(bin, { stdio: ['pipe', 'pipe', 'inherit'] })
const waiting = []
let rest = ''
app.stdout.on('data', (d) => { rest += d; const ls = rest.split('\n'); rest = ls.pop(); for (const l of ls) waiting.shift()?.(JSON.parse(l)) })
const ask = (m) => new Promise((r) => { waiting.push(r); app.stdin.write(`${JSON.stringify(m)}\n`) })

// A computer at an address it has moved from (server/relay.js, with relay/web/link.js's own side of it):
// MOVE as soon as it's asked something, then the answer.
const movedComputer = async () => {
  const link = await import('../../relay/web/link.js')
  const http = await import('node:http')
  const { WebSocketServer } = await import('ws')
  const mine = await link.newKey(true)
  const host = { privateKey: mine.privateKey, public: await link.rawPublic(mine) }
  const server = http.createServer()
  const wss = new WebSocketServer({ server })
  wss.on('connection', (c) => {
    let session = null
    c.send(JSON.stringify({ host: true }))
    const say = async (kind, id, body = new Uint8Array(0)) => c.send(await session.seal(link.pack(kind, id, body)))
    let last = Promise.resolve()
    c.on('message', (d) => { last = last.then(async () => {
      if (!session) { const w = await link.computerWelcome(host, link.readPlain(d), { known: () => ({}), pairing: () => null }); session = w.session; return c.send(link.plainFrame(w.welcome)) }
      const { kind, id } = link.unpack(await session.open(d))
      if (kind === link.K.REQ) await say(link.K.MOVE, 0, link.utf8(JSON.stringify({ url: 'https://new.example.com' })))
      if (kind !== link.K.END) return
      await say(link.K.HEAD, id, link.utf8(JSON.stringify({ s: 200, h: [] })))
      await say(link.K.BODY, id, link.utf8(JSON.stringify({ ok: true })))
      await say(link.K.END, id)
    }) })
    c.on('error', () => {})
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  return { url: `http://127.0.0.1:${server.address().port}`, key: link.b64u(host.public), close: () => { wss.close(); server.close(); server.closeAllConnections?.() } }
}

// Between the phone and a relay: passes on that many of the phone's messages, then hangs up, with nothing
// back after the handshake.
const cutShort = async (to, most) => {
  const http = await import('node:http')
  const { WebSocketServer, WebSocket } = await import('ws')
  const server = http.createServer()
  const wss = new WebSocketServer({ server })
  wss.on('connection', (c, req) => {
    const up = new WebSocket(to.replace(/^http/, 'ws') + req.url)
    let n = 0
    let answered = false
    const early = []
    const pass = (d, bin) => { up.send(d, { binary: bin }); if (bin && ++n === most) setTimeout(() => c.terminate(), 600) }
    up.on('open', () => early.splice(0).forEach((x) => pass(...x)))
    up.on('message', (d, bin) => { if (bin && answered) return; if (bin) answered = true; c.send(d, { binary: bin }) })
    c.on('message', (d, bin) => (up.readyState === 1 ? pass(d, bin) : early.push([d, bin])))
    c.on('close', () => setTimeout(() => up.close(), 500)); up.on('close', () => c.close()); up.on('error', () => c.terminate()); c.on('error', () => {})
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => { wss.close(); server.close(); server.closeAllConnections?.() } }
}

ok(/super\.viewDidLoad\(\)\n\s*defer \{ PushCenter\.shared\.controller = self \}/.test(read(IOS, 'BridgeAI', 'WebViewController.swift')), 'however the app opens, a notification finds its page')
ok(!/func userNotificationCenter\([^{]*\) async/.test(code(IOS, 'BridgeAI', 'PushCenter.swift')) && (code(IOS, 'BridgeAI', 'PushCenter.swift').match(/await MainActor\.run \{ done\(/g) || []).length === 2, 'a tap is finished on the main thread (iOS ends an app that does it on another)')

try {
  const v = JSON.parse(read(TEST, 'fixtures', 'push-vectors.json'))
  const opened = await Promise.all(v.map((x) => ask({ do: 'open', ...x })))
  ok(opened.every((o, i) => (v[i].bad ? o.no : o.text === v[i].text)), 'it opens the RFC\'s example, a computer\'s own and other alphabets, and not one that was changed', opened)
  const good = v[1]
  const b = Buffer.from(good.sealed, 'base64url')
  const e = crypto.createECDH('prime256v1'); e.generateKeys()
  const wrong = [
    { ...good, priv: v[2].priv }, { ...good, auth: v[2].auth }, { ...good, auth: 'AAAA' }, ...[0, 1, 20, 86, 103, b.length - 1].map((n) => ({ ...good, sealed: b.subarray(0, n).toString('base64url') })),
    { ...good, sealed: Buffer.concat([b, Buffer.from([0])]).toString('base64url') },
    { ...good, sealed: (() => { const x = Buffer.from(b); x.writeUInt32BE(20, 16); return x.toString('base64url') })() },
    { ...good, sealed: (() => { const x = Buffer.from(b); x[21] = 5; return x.toString('base64url') })() },
  ]
  ok((await Promise.all(wrong.map((x) => ask({ do: 'open', ...x })))).every((o) => o.no), 'nor one for another phone, cut short, longer than it says or with a key that isn\'t one, and none of them stops it', wrong.length)
  const long = JSON.stringify({ title: 'x', body: 'é'.repeat(1200) })
  const p = crypto.createECDH('prime256v1'); p.generateKeys()
  const auth = crypto.randomBytes(16).toString('base64url')
  ok((await ask({ do: 'open', priv: Buffer.concat([Buffer.alloc(32), p.getPrivateKey()]).subarray(-32).toString('base64url'), auth, sealed: encrypt(p.getPublicKey('base64url'), auth, long).toString('base64url') })).text === long, 'the longest a computer sends opens too')

  const note = (m) => ask({ do: 'note', text: typeof m === 'string' ? m : JSON.stringify(m) })
  const n = await note(JSON.parse(good.text))
  ok(n.title === 'Release notes needs you' && n.url === '/?agent=w1%3Ap3&ask=1&inbox=1' && n.buttons.map((x) => x.title).join() === 'Yes,No', 'a notification has its words, where it goes and its buttons', n)
  const odd = await note({ title: 't'.repeat(500), body: 'b'.repeat(9000), url: 'https://example.com/', actions: Array.from({ length: 9 }, (_, i) => ({ action: `a${i}`, title: 'Go', token: i ? 'x' : 'x'.repeat(5000) })) })
  ok(odd.title.length === 200 && odd.body === 3000 && odd.url === '/' && odd.buttons.length === 2, 'only as much as one needs, and never to another site', odd)
  const places = await Promise.all(['//example.com', '/\\example.com', 'javascript:alert(1)', '/api/x', '/?a=1#b', '/?a=1 b', '/?agent=1\n'].map((url) => note({ title: 'x', url })))
  ok(places.every((x) => x.url === '/') && (await note('nope')).no && (await note({ body: 'x' })).no && (await note([])).no, 'nor anywhere but Bridge AI\'s own page', places.map((x) => x.url))

  // ---------- A button, over the encrypted link ----------
  const relay = await startRelay('ios-push')
  const kit = await startKit('ios-push', { env: ({ data }) => { fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(relay.relayFile)); return {} } })
  await kit.api('/setup', { name: 'Tester' })
  await until(async () => (await kit.api('/relay')).online, 20000)
  const { code } = (await kit.api('/relay/pair', {})).pairing
  const device = await newKey(true)
  const phone = await linkAs(relay.url, { code, device, about: { name: 'Test iPhone' } })
  const jwk = (k) => crypto.webcrypto.subtle.exportKey('jwk', k)
  const pairing = { device: { priv: await jwk(device.privateKey), pub: await jwk(device.publicKey) }, hostKey: phone.hostKey }
  await phone.request('GET', '/api/version') // (kept once it has said something sealed)
  await until(async () => (await kit.api('/relay')).devices?.length, 10000)
  phone.close()
  const over = (o = {}) => ask({ do: 'ask', relay: relay.url, pairing, path: '/api/notify/answer', json: { token: 'not.one' }, ...o })
  const r = await over()
  ok(r.status === 200 && JSON.parse(r.body).ok === false && JSON.parse(r.body).why === 'not-valid', 'a button\'s token reaches Bridge AI on the computer, which says it isn\'t one of its own', r)
  const got = await over({ m: 'GET', path: '/api/version', json: undefined })
  ok(got.status === 200 && JSON.parse(got.body).version, 'and an answer comes back, opened', got)
  const both = await Promise.all([over(), over(), over({ json: { token: 'x'.repeat(300_000) } })])
  ok(both.every((x) => x.status >= 200 && !x.error), 'several at once, and a long one in pieces', both.map((x) => x.status || x.error))
  // A relay that takes a button's request to the computer, then goes quiet about what came of it.
  const quiet = await cutShort(relay.url, 4)
  const seen = () => { try { return fs.readFileSync(path.join(kit.data, 'push.json'), 'utf8').includes('made-up-address') } catch { return false } }
  await kit.api('/push/subscribe', { subscription: { endpoint: 'https://push.example.com/v1/send/made-up-address', keys: { p256dh: 'x', auth: 'y' } }, label: 'x' })
  const cut = await over({ relay: quiet.url, path: '/api/push/unsubscribe', json: { endpoint: 'https://push.example.com/v1/send/made-up-address' } })
  ok(cut.error === 'unsure' && !!(await until(() => !seen(), 5000, 50)), 'one that was on its way when the link ended may have been done, and it doesn\'t say otherwise', { cut, still: seen() })
  quiet.close()
  // A computer that has moved to another relay says so, sealed, then does what it was asked at the old one.
  const mover = await movedComputer()
  const after = await over({ relay: mover.url, pairing: { ...pairing, hostKey: mover.key } })
  ok(after.status === 200 && JSON.parse(after.body).ok === true, 'a computer that moved relay still answers at the old one, and that\'s what it says', after)
  mover.close()
  const wordy = await note({ title: 'x', actions: [{ action: 'a0', title: `Yes, and don't ask again for: ${'x'.repeat(60)}`, token: 't' }, { action: 'a1', title: 'No', token: 't', safe: true }] })
  ok(wordy.buttons.map((x) => x.title).join() === 'No', 'a button whose words don\'t all fit isn\'t offered', wordy.buttons)
  const stranger = await newKey(true)
  const asStranger = { ...pairing, device: { priv: await jwk(stranger.privateKey), pub: await jwk(stranger.publicKey) } }
  const e2 = crypto.createECDH('prime256v1'); e2.generateKeys()
  const refused = [await over({ pairing: asStranger }), await over({ pairing: { ...pairing, hostKey: e2.getPublicKey('base64url') } }), await over({ pairing: { hostKey: pairing.hostKey } })]
  ok(refused.map((x) => x.error).join() === 'refused,refused,notPaired', 'a phone that isn\'t paired gets nowhere, and a computer with another key gets nothing', refused)
  await kit.stop()
  const off = await over()
  ok(off.error === 'offline', 'with the computer off, it says so rather than wait', off)
  const nowhere = await over({ relay: 'http://127.0.0.1:9', within: 3 })
  ok(nowhere.error === 'unreachable', 'and with no relay there either', nowhere)
  await relay.stop?.()
} finally {
  app.stdin.end()
  app.kill()
  fs.rmSync(bin, { force: true })
}
done()
