// A phone paired with one computer reaching your other computers linked with it, each through its own
// relay, checked from the computers' side: three Bridge AIs (Studio, Desk and Laptop) each on its own
// relay (stand-ins/relay.mjs), linked, and phones spoken for here (lib/linkclient.mjs) as the phone
// page does it (relay/web/shell.js syncComputers). What each computer decides holds:
//   Studio says which computers are linked, and asks one for a code only for a phone paired with it
//   and kept there, never for a computer, and only from one it kept itself;
//   the computer it's for makes the code only for the key the phone made for it: the code works once,
//   for that key alone (Studio, which passes it on, or anyone who saw it, pairs nothing with it), and
//   the phone pairs as a new phone there, listed with the computer it came through;
//   Which Devices May Connect there checks the phone as it comes through Studio before any code is
//   made: one not let in gets none, and one let in that way is let in when it pairs, the same phone;
//   a phone removed there isn't paired through Studio again; one removed on Studio goes from the
//   others too (now, or once each is back); one unlinked from Studio takes the phones that came
//   through it.
// And what newly waits on you on Desk reaches Studio's phones, saying it's on Desk, but not Studio's
// own browser; with the counts kept as names never.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { newKey, rawPublic, b64u } from '../../relay/web/link.js'
import { startKit, startRelay, checks, until, sleep, TEST, OUT } from '../lib/harness.mjs'
import { linkAs } from '../lib/linkclient.mjs'

const { ok, done } = checks('phone-handoff')
const relays = []
const kits = []
const pushed = path.join(OUT, `phone-handoff-push-${process.pid}.jsonl`)
fs.rmSync(pushed, { force: true })
const kitWith = async (name, rel, env = {}) => {
  const k = await startKit(`handoff-${name.toLowerCase()}`, {
    window: true,
    config: { trials: { 'remote-screen': true } },
    env: ({ data }) => { fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(rel.relayFile)); return { BRIDGE_COMPUTER_NAME: name, BRIDGE_LINK_PING_MS: '1500', ...env } },
  })
  kits.push(k)
  await k.api('/setup', { name: 'Tester' })
  return k
}
const other = async (k, name) => (await k.api('/machines')).machines.find((m) => m.name === name) || null
const online = (k, name) => until(async () => (await other(k, name))?.online === true, 40000, 300)
const devices = async (k) => (await k.api('/relay')).devices
const computerOn = async (k, rel) => (await devices(k)).find((d) => d.kind === 'computer' && d.relay === rel.url) || null
const safety = (key) => createHash('sha256').update(Buffer.from(key, 'base64url')).digest('hex').slice(0, 12).toUpperCase().match(/.{4}/g).join(' ')
// A phone's key for one computer, as the phone page makes one: { device, d }.
const keyFor = async () => { const device = await newKey(true); return { device, d: b64u(await rawPublic(device)) } }
// The phone asking Studio for a code for one of your computers, through its link.
const handoff = (phone, rel, d) => phone.request('POST', '/api/relay/handoff', { relay: rel.url, d })
const codeOf = (link) => new URLSearchParams(new URL(link).hash.slice(1)).get('pair')
// A phone pairing with a code, as the page does: what it says of itself sealed first, then a request,
// by which the computer has it on its list.
const phoneWith = async (rel, code, name, device = null) => {
  const p = await linkAs(rel.url, { code, name, about: { name }, ...(device ? { device } : {}) })
  if (p.deviceId) p.answer = await p.request('GET', '/api/version')
  return p
}

try {
  const [ra, rb, rc] = [await startRelay('handoff-studio'), await startRelay('handoff-desk'), await startRelay('handoff-laptop')]
  relays.push(ra, rb, rc)
  const a = await kitWith('Studio', ra, { BRIDGE_TEST_PUSH: pushed })
  const b = await kitWith('Desk', rb)
  const c = await kitWith('Laptop', rc)
  b.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
  await b.api('/agents/catalog')
  ok(!!(await until(async () => (await a.api('/relay')).online && (await b.api('/relay')).online && (await c.api('/relay')).online, 20000)), 'each is connected to its own relay')
  // Studio links Desk and Laptop with their codes (each links back by itself).
  for (const [k, name] of [[b, 'Desk'], [c, 'Laptop']]) await a.api('/machines', { link: (await k.api('/relay/pair', {})).pairing.link })
  ok(!!(await online(a, 'Desk')) && !!(await online(a, 'Laptop')) && !!(await online(b, 'Studio')) && !!(await online(c, 'Studio')), 'Studio is linked with Desk and Laptop, both ways')

  // ---------- Studio says which computers are linked, to its own phone alone ----------
  const pocket = await phoneWith(ra, (await a.api('/relay/pair', {})).pairing.code, 'Pocket')
  const listed = await pocket.request('GET', '/api/relay/handoff')
  const relaysListed = (listed.json?.computers || []).map((x) => x.relay).sort()
  ok(listed.status === 200 && JSON.stringify(relaysListed) === JSON.stringify([rb.url, rc.url].sort()) && listed.json.kept === false && listed.json.here === 'Studio', 'a phone paired with Studio is told your computers linked with it, each with its own relay, and that it isn\'t kept on Studio yet', listed.json)
  const desk = await other(b, 'Studio')
  const asComputer = await fetch(`${b.url}/m/${desk.id}/api/relay/handoff`).then((r) => r.json())
  ok(asComputer?.code === 'notPhone' && !asComputer.computers, 'another of your computers asking Studio the same: turned away (only a phone paired with it asks)', asComputer)
  const { device: deskKey, d: deskD } = await keyFor()
  const notKept = await handoff(pocket, rb, deskD)
  ok(notKept.json?.code === 'keep' && /Keep this phone in Bridge AI on Studio/.test(notKept.json.error) && !notKept.json.link, 'not kept on Studio yet: no code for Desk, and it says to keep it there first (a code that got out reaches Studio at most)', notKept.json)
  await a.api(`/relay/devices/${pocket.deviceId}/keep`, {})

  // ---------- the computer it's for: only from a computer it kept ----------
  const studioOnDesk = await computerOn(b, ra)
  ok(!!studioOnDesk?.fresh, 'Studio linked with Desk\'s code: new on Desk, not kept yet', studioOnDesk)
  const unkept = await handoff(pocket, rb, deskD)
  ok(unkept.json?.code === 'keepThere' && /Keep Studio in Bridge AI on Desk first/.test(unkept.json.error), 'Desk hasn\'t kept Studio: it makes no code for Studio\'s phone, and says so', unkept.json)
  await b.api(`/relay/devices/${studioOnDesk.id}/keep`, {})
  await c.api(`/relay/devices/${(await computerOn(c, ra)).id}/keep`, {})
  const notAKey = await handoff(pocket, rb, 'not-a-key')
  ok(/isn't a phone's key/.test(notAKey.json?.error || '') && !notAKey.json.link, 'a key that isn\'t one: no code', notAKey.json)

  // ---------- a code for the phone's own key ----------
  const got = await handoff(pocket, rb, deskD)
  const deskSafety = (await b.api('/machines')).here.safety
  ok(got.status === 200 && got.json.relay === rb.url && got.json.name === 'Desk' && new URL(got.json.link).origin === rb.url && /^[A-Z2-9]{4}(-[A-Z2-9]{4}){4}$/.test(codeOf(got.json.link)) && safety(got.json.host) === deskSafety, 'kept on both: Desk makes a one-time code, handed on through Studio, with where Desk is and its key (the security code Desk shows for itself)', got.json)
  const code = codeOf(got.json.link)
  const thief = await linkAs(rb.url, { code, name: 'Studio Mac', about: { name: 'Studio Mac' } })
  ok(thief.refused?.why === 'code-expired', 'the code with any other key (Studio itself, or anyone who saw it on the way): turned away, as a code that didn\'t work', thief.refused)
  const pocketDesk = await linkAs(rb.url, { device: deskKey, code, name: 'Pocket', about: { name: 'Pocket' } })
  ok((await pocketDesk.request?.('GET', '/api/version'))?.status === 200, 'with the key the phone made for Desk: it pairs, through Desk\'s own relay, and is answered', pocketDesk.refused)
  const onDesk = (await devices(b)).find((d) => d.id === pocketDesk.deviceId)
  ok(onDesk?.kind === 'phone' && onDesk.name === 'Pocket' && onDesk.fresh && onDesk.through?.name === 'Studio' && onDesk.through.for === pocket.deviceId, 'Desk lists it as a new phone (Keep it if it\'s yours), paired through Studio', onDesk)
  ok((await b.api('/machines')).newDevices.some((d) => d.id === pocketDesk.deviceId && d.through === 'Studio'), 'and the app on Desk says so, with Keep and Remove')
  const again = await linkAs(rb.url, { device: deskKey, code, name: 'Pocket' })
  ok(again.refused?.why === 'code-expired', 'the code works once', again.refused)
  pocketDesk.close?.()

  // ---------- Which Devices May Connect, where the phone goes ----------
  // A guardrail on Laptop: Studio's phone, first seen through Studio, starts New there and gets no code.
  await c.api('/remote/ask-first', { on: true })
  const { device: lapKey, d: lapD } = await keyFor()
  const shut = await handoff(pocket, rc, lapD)
  ok(shut.json?.code === 'notLetIn' && /Laptop hasn't let/.test(shut.json.error) && !shut.json.link, 'Laptop with a guardrail: Studio\'s phone, as it comes through Studio, isn\'t let in yet, so Laptop makes no code for it', shut.json)
  const studioOnLaptop = await computerOn(c, ra)
  const via = `${studioOnLaptop.id}/${pocket.deviceId}`
  await c.app('/remote/devices', { id: via, allowed: true })
  const lap = await handoff(pocket, rc, lapD)
  const pocketLap = lap.json?.link ? await linkAs(rc.url, { device: lapKey, code: codeOf(lap.json.link), name: 'Pocket', about: { name: 'Pocket' } }) : null
  const lapAnswer = await pocketLap?.request?.('GET', '/api/version')
  ok(lapAnswer?.status === 200, 'let in on Laptop as it comes through Studio: a code, and paired, it\'s let in there as the same phone (not New again)', lapAnswer || lap.json)
  const access = (await c.api('/remote')).access?.devices || []
  const direct = access.find((d) => d.id === pocketLap?.deviceId)
  ok(direct?.allowed && direct.same?.includes(via) && access.find((d) => d.id === via)?.same?.includes(direct.id), 'Laptop\'s Which Devices May Connect lists the two as the same phone, each offering the other', { direct, via: access.find((d) => d.id === via) })
  // Kept out there as it comes through Studio: nothing more for it.
  await c.app('/remote/devices', { id: via, allowed: false })
  const { d: lapD2 } = await keyFor()
  ok((await handoff(pocket, rc, lapD2)).json?.code === 'notLetIn', 'kept out on Laptop as it comes through Studio: no code')
  await c.app('/remote/devices', { id: via, allowed: true })

  // ---------- removed on Desk: not paired through Studio again ----------
  await b.api(`/relay/devices/${pocketDesk.deviceId}`, null, 'DELETE')
  const { d: deskD2 } = await keyFor()
  const refused = await handoff(pocket, rb, deskD2)
  ok(refused.json?.code === 'removedHere' && /Desk removed this phone/.test(refused.json.error) && !refused.json.link, 'removed on Desk: Desk makes no code for it through Studio again, and says how to pair it there yourself', refused.json)

  // ---------- what newly waits on Desk reaches Studio's phones ----------
  await pocket.request('POST', '/api/push/subscribe', { subscription: { endpoint: 'https://push.example/pocket', keys: { p256dh: 'p', auth: 'a' } }, label: 'Pocket' })
  await a.api('/push/subscribe', { subscription: { endpoint: 'https://push.example/studio-browser', keys: { p256dh: 'p', auth: 'a' } }, label: 'Mac, Chrome' })
  await until(async () => (await other(a, 'Desk'))?.needs !== null, 20000)
  const dir = path.join(b.home, 'code', 'deploy')
  fs.mkdirSync(dir, { recursive: true })
  await b.api('/agents/launch', { kind: 'claude', cwd: dir, label: 'Deploy', newSpace: 'deploy', prompt: 'ask npm run deploy' })
  const notes = () => { try { return fs.readFileSync(pushed, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }
  const told = await until(() => notes().find((n) => /needs you, on Desk$/.test(n.note.title)), 60000, 500)
  ok(!!told && told.to === 'Pocket' && told.note.url === '/?inbox=1', 'an agent on Desk asks for permission: Studio\'s phone hears it, saying it\'s on Desk, and it opens Needs You', told || notes())
  ok(!notes().some((n) => /on Desk$/.test(n.note.title) && n.here), 'not Studio\'s own browser (Desk tells its own)', notes())

  // ---------- removed on Studio: gone from the others too ----------
  ok((await devices(c)).some((d) => d.id === pocketLap.deviceId), 'before: Laptop has the phone that came through Studio')
  await a.api(`/relay/devices/${pocket.deviceId}`, null, 'DELETE')
  ok(!!(await until(async () => !(await devices(c)).some((d) => d.id === pocketLap.deviceId), 20000, 300)), 'the phone removed on Studio: Laptop forgets the one that came through Studio for it, at once')
  // ...and one that's off then, once it's back.
  const pocket2 = await phoneWith(ra, (await a.api('/relay/pair', {})).pairing.code, 'Pocket 2')
  await a.api(`/relay/devices/${pocket2.deviceId}/keep`, {})
  await c.app('/remote/ask-first', { on: false })
  await c.app('/remote/devices', { id: `${studioOnLaptop.id}/${pocket2.deviceId}`, allowed: true }).catch(() => {})
  const { device: k2, d: d2 } = await keyFor()
  const h2 = await handoff(pocket2, rc, d2)
  const pocket2Lap = h2.json?.link ? await phoneWith(rc, codeOf(h2.json.link), 'Pocket 2', k2) : null
  ok(!!pocket2Lap?.deviceId && (await devices(c)).some((d) => d.id === pocket2Lap.deviceId), 'a second phone of Studio\'s comes to Laptop the same way', h2.json)
  c.stop()
  await until(async () => (await other(a, 'Laptop'))?.online === false, 30000, 300)
  await a.api(`/relay/devices/${pocket2.deviceId}`, null, 'DELETE')
  const machinesFile = JSON.parse(fs.readFileSync(path.join(a.data, 'machines.json'), 'utf8'))
  ok(machinesFile.machines.find((m) => m.relay === rc.url)?.forget?.includes(pocket2.deviceId), 'removed on Studio while Laptop is off: Studio keeps it to tell Laptop', machinesFile.machines.map((m) => ({ relay: m.relay, forget: m.forget })))
  await c.restart()
  ok(!!(await until(async () => (await c.api('/relay').catch(() => null))?.devices && !(await devices(c)).some((d) => d.id === pocket2Lap.deviceId), 60000, 500)), 'Laptop back: it forgets that phone too')

  // ---------- unlinked: the phones that came through it go ----------
  const pocket3 = await phoneWith(ra, (await a.api('/relay/pair', {})).pairing.code, 'Pocket 3')
  await a.api(`/relay/devices/${pocket3.deviceId}/keep`, {})
  await online(a, 'Laptop')
  const { device: k3, d: d3 } = await keyFor()
  const h3 = await handoff(pocket3, rc, d3)
  const pocket3Lap = h3.json?.link ? await phoneWith(rc, codeOf(h3.json.link), 'Pocket 3', k3) : null
  ok(!!pocket3Lap?.deviceId, 'a third phone of Studio\'s comes to Laptop', h3.json)
  await a.api(`/machines/${(await other(a, 'Laptop')).id}`, null, 'DELETE')
  ok(!!(await until(async () => !(await devices(c)).some((d) => d.id === pocket3Lap.deviceId), 20000, 300)), 'Laptop unlinked from Studio: the phone that came through Studio goes from Laptop too')
  const after = await pocket3.request('GET', '/api/relay/handoff')
  ok(!(after.json?.computers || []).some((x) => x.relay === rc.url), 'and Studio no longer lists Laptop to its phone, which forgets it (relay/web/shell.js)', after.json)

  // ---------- usage stats: counted, never named ----------
  const schema = JSON.parse(fs.readFileSync(path.join(TEST, '..', 'shared', 'telemetry-schema.json'), 'utf8'))
  ok(!!schema.counters['phone.handed'] && !!schema.counters['phone.handedHere'], 'the counts are on the public list (shared/telemetry-schema.json)')
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  for (const k of kits) console.log(k.log().slice(-2000))
} finally {
  for (const k of kits) k.stop()
  for (const r of relays) r.stop()
  await sleep(100)
}
process.exit(done().fail ? 1 : 0)
