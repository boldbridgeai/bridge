// A phone reaching your other computers each through its own relay (phone-handoff), attacked: each
// way the security reviews of it got past what each computer decides, run again, and each now turned
// away, with the controls that show the way it's meant to work still works. Four Bridge AIs (Studio,
// Desk, Laptop and Spare), each on its own relay (stand-ins/relay.mjs), Studio linked with the other
// three, and phones spoken for here (lib/linkclient.mjs) as the phone page does it. Desk's codes last
// 20 s here (BRIDGE_HANDED_MS), Laptop's the 2 minutes they do; Spare keeps a code that's cut off
// (BRIDGE_TEST_HANDED_CUT=keep), so what's checked as one is used is what turns it away, and its
// lockout lasts 6 s (standing in for 15 minutes passing). Checked:
//   the Remote Access Password's lockout carries over to every pairing of the phone through Studio
//     (and to the phone through Studio itself), and no code is made for it meanwhile; the count for
//     everything through Studio forgets tries a lockout old, and alone never locks out (or refuses a
//     code to) a phone let in on its own;
//   a code lasts 2 minutes, and pairs nothing once the phone is removed (on Studio, or there), kept
//     out (it, or Studio), locked out, or Studio unlinked; nor one made before such a cut, though the
//     code is still there; what's checked at its hello is checked again as it pairs;
//   through Studio's /m/ proxy, a phone Studio hasn't kept gets no code for Laptop, and no phone can
//     remove or keep out another's pairing there, header or not; a program on Laptop holding its key
//     can't ask for either as Studio; each refused saying why;
//   with Remote Screen and Preview off, a phone New on Desk as it comes through Studio is New when it
//     pairs directly too;
//   one phone, two ways (paired directly through Studio, and through Studio): unticked either way on
//     Laptop, it's out both ways; Laptop keeping Studio out keeps out the phones paired through it;
//   unticked on Studio, the phone is kept out of Laptop too (let back in there only), also while Laptop
//     keeps Studio out, and once Laptop is back from being off (the app on Studio saying meanwhile
//     which phones Laptop hasn't heard of); told only to the computers it was handed to;
//   removed on Studio: forgotten on Laptop, for good, also while Laptop keeps Studio out, and once
//     it's back; Studio unlinking Laptop while it was off, Spare unlinking Studio, Studio stopping its
//     relay: each takes the phones that came through Studio;
//   kept out on Desk, the phone isn't let back in by pairing again through Studio, nor by removing
//     itself and pairing again, until you let it in there;
//   codes asked for so many times, at most, on each computer.
import fs from 'node:fs'
import path from 'node:path'
import { newKey, rawPublic, b64u, K, json } from '../../relay/web/link.js'
import { startKit, startRelay, checks, until, sleep } from '../lib/harness.mjs'
import { linkAs } from '../lib/linkclient.mjs'

const { ok, done } = checks('phone-handoff-security')
const relays = []
const kits = []
const kitWith = async (name, rel, env = {}) => {
  const k = await startKit(`hsec-${name.toLowerCase()}`, {
    window: true,
    config: { remoteScreen: { on: true } },
    env: ({ data }) => { fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(rel.relayFile)); return { BRIDGE_COMPUTER_NAME: name, BRIDGE_LINK_PING_MS: '1500', BRIDGE_REMOTE_ICE: 'none', BRIDGE_TEST_SCREEN: 'fake', ...env } },
  })
  kits.push(k)
  await k.api('/setup', { name: 'Tester' })
  return k
}
const other = async (k, name) => (await k.api('/machines')).machines.find((m) => m.name === name) || null
const online = (k, name) => until(async () => (await other(k, name))?.online === true, 40000, 300)
const devices = async (k) => (await k.api('/relay')).devices
const computerOn = async (k, rel) => (await devices(k)).find((d) => d.kind === 'computer' && d.relay === rel.url) || null
const keyFor = async () => { const device = await newKey(true); return { device, d: b64u(await rawPublic(device)) } }
const handoff = (phone, rel, d) => phone.request('POST', '/api/relay/handoff', { relay: rel.url, d })
const codeOf = (link) => { try { return new URLSearchParams(new URL(link).hash.slice(1)).get('pair') } catch { return 'AAAA-AAAA-AAAA-AAAA-AAAA' } }
// (A computer answers so many new keys' hellos in a few seconds, and lets the rest go unanswered, and
// this suite pairs many: one let go tries again a moment later, as a phone does.)
const link = async (url, o) => {
  for (let i = 0; ; i++) {
    const p = await linkAs(url, o).catch((e) => ({ error: e.message }))
    if ((p.refused?.why !== 'busy' && !p.unanswered) || i >= 15) return p
    await sleep(1000)
  }
}
const phoneWith = async (rel, code, name, device = null) => {
  const p = await link(rel.url, { code, name, about: { name }, ...(device ? { device } : {}) })
  if (p.deviceId) p.answer = await p.request('GET', '/api/version')
  return p
}
// A phone pairing with a handed code: { p: the link (or why not), answered, a: the answer }.
const pairWith = async (rel, k, code, name) => {
  const p = await link(rel.url, { device: k.device, code, name, about: { name } })
  const a = p.deviceId ? await p.request('GET', '/api/version').catch((e) => ({ error: e.message })) : null
  return { p, answered: a?.status === 200, a }
}
const machinesOf = (k) => JSON.parse(fs.readFileSync(path.join(k.data, 'machines.json'), 'utf8')).machines
const forgets = (k) => machinesOf(k).map((m) => ({ relay: m.relay, forget: m.forget || [] }))
const relayOf = (k) => JSON.parse(fs.readFileSync(path.join(k.data, 'relay.json'), 'utf8'))
const rowOf = async (k, id) => ((await k.api('/remote')).access?.devices || []).find((d) => d.id === id) || null
const statusOf = async (p, m, u, body) => { const r = await p.request(m, u, body).catch((e) => ({ error: e.message })); return r.status ?? r.error ?? (r.gone ? 'gone' : null) }
// A request through the phone's link with headers of its own (the page can send any).
let rid = 100000
async function requestWith(phone, m, u, body, h) {
  const id = rid++
  await phone.send(K.REQ, id, { m, u, h: [['content-type', 'application/json'], ...h], body: !!body })
  if (body) { await phone.send(K.BODY, id, new TextEncoder().encode(JSON.stringify(body))); await phone.send(K.END, id) }
  let head = null
  let out = ''
  for (;;) {
    const r = await phone.next()
    if (r.id !== id) continue
    if (r.kind === K.HEAD) head = json(r.body)
    else if (r.kind === K.BODY) out += Buffer.from(r.body).toString('utf8')
    else if (r.kind === K.ERR) return { error: Buffer.from(r.body).toString('utf8') }
    else if (r.kind === K.END) { let j = null; try { j = JSON.parse(out) } catch { /* not JSON */ } return { status: head?.s, json: j } }
  }
}
// Wrong passwords on one screen session: what each answer was.
let sid = 5000
async function guess(phone, n, u = '/api/remote/view?source=screen:') {
  if (typeof phone?.send !== 'function') return ['not paired']
  const id = sid++
  await phone.send(K.WS_OPEN, id, { u })
  const read = async () => {
    for (;;) {
      const r = await phone.next(10000)
      if (r.id !== id) continue
      if (r.kind === K.WS_MSG && r.body[0] === 1) { try { const m = JSON.parse(Buffer.from(r.body.subarray(1)).toString('utf8')); if (m.t === 'password' || m.t === 'error' || m.t === 'hello') return m } catch { /* not JSON */ } }
      if (r.kind === K.WS_CLOSE) return { t: 'closed', ...json(r.body) }
    }
  }
  const out = []
  let m = await read()
  out.push(m)
  for (let i = 0; i < n && m.t === 'password'; i++) {
    await phone.send(K.WS_MSG, id, Buffer.concat([Buffer.from([1]), Buffer.from(JSON.stringify({ t: 'password', p: `wrong-${sid}-${i}` }))]))
    m = await read()
    out.push(m)
  }
  await phone.send(K.WS_CLOSE, id, { c: 1000, r: '' }).catch(() => {})
  return out.map((x) => (x.t === 'password' ? `pw(left=${x.left})` : x.t === 'error' ? `error:${x.code}` : x.t))
}

try {
  const [ra, rb, rc, rd] = [await startRelay('hsec-studio'), await startRelay('hsec-desk'), await startRelay('hsec-laptop'), await startRelay('hsec-spare')]
  relays.push(ra, rb, rc, rd)
  const a = await kitWith('Studio', ra)
  const b = await kitWith('Desk', rb, { BRIDGE_HANDED_MS: '20000' })
  const c = await kitWith('Laptop', rc)
  const s = await kitWith('Spare', rd, { BRIDGE_TEST_HANDED_CUT: 'keep', BRIDGE_REMOTE_LOCK_MS: '6000' })
  ok(!!(await until(async () => (await a.api('/relay')).online && (await b.api('/relay')).online && (await c.api('/relay')).online && (await s.api('/relay')).online, 20000)), 'each is connected to its own relay')
  for (const k of [b, c, s]) await a.you('/machines', { link: (await k.api('/relay/pair', {})).pairing.link })
  ok(!!(await online(a, 'Desk')) && !!(await online(a, 'Laptop')) && !!(await online(a, 'Spare')) && !!(await online(b, 'Studio')) && !!(await online(c, 'Studio')) && !!(await online(s, 'Studio')), 'Studio is linked with Desk, Laptop and Spare, both ways')
  await b.you(`/relay/devices/${(await computerOn(b, ra)).id}/keep`, {})
  await c.you(`/relay/devices/${(await computerOn(c, ra)).id}/keep`, {})
  await s.you(`/relay/devices/${(await computerOn(s, ra)).id}/keep`, {})
  const studioOnDesk = await computerOn(b, ra)
  const studioOnLaptop = await computerOn(c, ra)
  const studioOnSpare = await computerOn(s, ra)
  const deskAtStudio = await other(a, 'Desk')
  const laptopAtStudio = await other(a, 'Laptop')
  const spareAtStudio = await other(a, 'Spare')
  const kept = async (name) => { const p = await phoneWith(ra, (await a.api('/relay/pair', {})).pairing.code, name); if (!p.deviceId) throw new Error(`${name} didn't pair with Studio: ${JSON.stringify(p.refused || p.unanswered || p.error || p.offline)}`); await a.you(`/relay/devices/${p.deviceId}/keep`, {}); return p }
  // One paired with a computer directly, by a code Studio handed it: kept there, by its person.
  const keepOn = (k, p) => k.you(`/relay/devices/${p.deviceId}/keep`, {})
  // A phone of Studio's handed to a computer (at: its kit, rel: its relay, viaId: its id on Studio) and
  // paired there directly: { p: on Studio, d: its pairing there, h: the code's answer, k: its key }.
  const handed = async (name, at, rel, viaId, allow = null) => {
    const p = await kept(name)
    await p.request('GET', `/m/${viaId}/api/version`)
    if (allow) await at.app('/remote/devices', { id: `${allow}/${p.deviceId}`, allowed: true }).catch(() => {})
    const k = await keyFor()
    const h = await handoff(p, rel, k.d)
    const d = await pairWith(rel, k, codeOf(h.json?.link), name)
    return { p, d, h, k }
  }

  // ---------- the Remote Access Password's lockout on Desk, whichever pairing tries ----------
  const pocket = await kept('Pocket')
  await pocket.request('GET', `/m/${deskAtStudio.id}/api/version`)
  await b.app('/remote/password', { password: 'correct horse battery' })
  await b.app('/remote/devices', { id: `${studioOnDesk.id}/${pocket.deviceId}`, allowed: true }).catch(() => {})
  const k1 = await keyFor()
  const c1 = await handoff(pocket, rb, k1.d)
  const d1 = await pairWith(rb, k1, codeOf(c1.json?.link), 'Pocket')
  ok(c1.status === 200 && d1.answered, 'control: Studio\'s phone, let in on Desk, gets a code and pairs with Desk directly', [c1.json, d1.a])
  const asNew = await guess(d1.p, 0)
  ok(asNew.join() === 'error:device', 'New on Desk, whatever Studio says of it: no screen, nor a password to try, until Desk keeps it', asNew)
  await keepOn(b, d1.p)
  const first = await guess(d1.p, 3)
  ok(first.join() === 'pw(left=5),pw(left=4),pw(left=3),pw(left=2)', 'control: three wrong passwords from that pairing leave it two tries on Desk', first)
  d1.p.close?.()
  // Paired again through Studio, with a new key: the same phone, with the tries it had left.
  const k2 = await keyFor()
  const c2 = await handoff(pocket, rb, k2.d)
  const d2 = await pairWith(rb, k2, codeOf(c2.json?.link), 'Pocket')
  ok(c2.status === 200 && d2.answered, 'control: it gets a new code and pairs again', [c2.json, d2.a])
  await keepOn(b, d2.p)
  const second = await guess(d2.p, 2)
  ok(second[0] === 'pw(left=2)' && second.at(-1) === 'error:locked', 'paired again through Studio, it doesn\'t start with five tries of its own: two more wrong and it\'s locked out', second)
  d2.p.close?.()
  const throughStudio = await guess(pocket, 1, `/m/${deskAtStudio.id}/api/remote/view?source=screen:`)
  ok(throughStudio[0] === 'error:locked', 'and the phone as it comes through Studio is locked out there too', throughStudio)
  const again = await handoff(pocket, rb, (await keyFor()).d)
  ok(again.json?.code === 'locked' && !again.json.link, 'while it\'s locked out there, Desk makes no code for that phone (no new pairing to try from)', again.json)
  const locks = (await b.api('/remote')).access?.locks || []
  ok(locks.some((l) => l.id === `${studioOnDesk.id}/${pocket.deviceId}` && l.name === 'Studio' && l.for === 'Pocket'), 'Desk lists the lockout as Pocket\'s through Studio', locks)
  // Everything through Studio locked out (four phones of Studio's, five wrong each): a phone let in on
  // its own isn't, paired directly, nor refused a code; through Studio it is.
  const many = []
  for (const name of ['Guess A', 'Guess B', 'Guess C', 'Guess D']) {
    const g = await kept(name)
    await g.request('GET', `/m/${deskAtStudio.id}/api/version`)
    await b.app('/remote/devices', { id: `${studioOnDesk.id}/${g.deviceId}`, allowed: true }).catch(() => {})
    many.push(await guess(g, 5, `/m/${deskAtStudio.id}/api/remote/view?source=screen:`))
    g.close()
  }
  const allLocked = ((await b.api('/remote')).access?.locks || []).some((l) => l.id === `${studioOnDesk.id}/*`)
  ok(allLocked, 'control: four phones of Studio\'s, five wrong passwords each, lock out everything through Studio on Desk', many)
  const bys = await handed('Bystander', b, rb, deskAtStudio.id, studioOnDesk.id)
  ok(bys.h.status === 200 && bys.d.answered, 'a phone let in on Desk on its own still gets a code meanwhile, and pairs', [bys.h.json, bys.d.a])
  await keepOn(b, bys.d.p)
  const bysDirect = await guess(bys.d.p, 0)
  ok(bysDirect[0] === 'pw(left=5)', '...and paired directly, it isn\'t locked out by everything through Studio being', bysDirect)
  const bysVia = await guess(bys.p, 0, `/m/${deskAtStudio.id}/api/remote/view?source=screen:`)
  ok(bysVia[0] === 'error:locked', 'through Studio, it is (everything through Studio is locked out there)', bysVia)
  bys.d.p.close?.()
  bys.p.close()
  await b.app('/remote/password', { remove: true })
  for (const l of (await b.api('/remote')).access?.locks || []) await b.app(`/remote/locks/${encodeURIComponent(l.id)}/clear`, {}).catch(() => {})
  ok(!((await b.api('/remote')).access?.locks || []).length, 'control: Unlock at Desk lifts each', (await b.api('/remote')).access?.locks)
  // A code Desk hands now, kept unused: Desk's last 20 s here (Laptop's, below, 2 minutes).
  const kExp = await keyFor()
  const exp = await handoff(pocket, rb, kExp.d)
  const expAt = Date.now()
  ok(!!exp.json?.link && Math.abs(Date.parse(exp.json.until) - expAt - 20000) < 3000, 'control: Desk says when its code stops working (20 s here)', exp.json)
  pocket.close()

  // ---------- codes held across a removal ----------
  const p1 = await kept('Thief1')
  const k1b = await keyFor()
  const h1 = await handoff(p1, rc, k1b.d)
  const life = Date.parse(h1.json?.until) - Date.now()
  ok(h1.status === 200 && !!h1.json?.link && life > 110000 && life <= 120000, 'a code lasts 2 minutes (Laptop says until when)', [h1.json, life])
  await a.you(`/relay/devices/${p1.deviceId}`, null, 'DELETE')
  ok(!!(await until(() => forgets(a).every((m) => !m.forget.includes(p1.deviceId)), 15000, 200)), 'control: Studio tells Laptop it removed the phone', forgets(a))
  const late = await pairWith(rc, k1b, codeOf(h1.json?.link), 'Thief1')
  ok(!late.answered && late.p.refused?.why === 'code-expired', 'removed on Studio, the code it held for Laptop pairs nothing', late.p.refused || late.a)
  ok(!(await devices(c)).some((d) => d.name === 'Thief1'), '...and it isn\'t on Laptop')
  ok((relayOf(c).handedOut || []).some((x) => x.through === studioOnLaptop.id && x.for === p1.deviceId && x.gone), '...and Laptop takes it through Studio no more, for good (a code asked for before, come after, is turned away too)', relayOf(c).handedOut)
  p1.close()

  const p2 = await kept('Thief2')
  const k2b = await keyFor()
  const [h2a, h2b] = [await handoff(p2, rc, k2b.d), await handoff(p2, rc, k2b.d)]
  const firstPair = await pairWith(rc, k2b, codeOf(h2a.json?.link), 'Thief2')
  firstPair.p.close?.()
  await c.you(`/relay/devices/${firstPair.p.deviceId}`, null, 'DELETE') // removed on Laptop
  ok((await handoff(p2, rc, (await keyFor()).d)).json?.code === 'removedHere', 'control: removed on Laptop, Laptop makes no new code for it')
  const secondPair = await pairWith(rc, k2b, codeOf(h2b.json?.link), 'Thief2')
  ok(!secondPair.answered && secondPair.p.refused?.why === 'code-expired', 'removed on Laptop, the second code it was handed before pairs nothing', secondPair.p.refused || secondPair.a)
  p2.close()

  // ---------- Studio's /m/ proxy: only Studio itself asks ----------
  const p3 = await phoneWith(ra, (await a.api('/relay/pair', {})).pairing.code, 'Unkept')
  const k3b = await keyFor()
  ok((await p3.request('GET', `/m/${laptopAtStudio.id}/api/version`)).status === 200, 'control: a phone of Studio\'s reaches Laptop through Studio\'s /m/ proxy')
  ok((await handoff(p3, rc, k3b.d)).json?.code === 'keep', 'control: not kept on Studio, Studio asks Laptop for nothing')
  const viaProxy = await p3.request('POST', `/m/${laptopAtStudio.id}/api/relay/handed`, { d: k3b.d })
  ok(viaProxy.json?.code === 'notItself' && !viaProxy.json.link, 'not kept on Studio, it gets no code asking Laptop through the proxy: only Studio itself asks', viaProxy)
  const forged = await requestWith(p3, 'POST', `/m/${laptopAtStudio.id}/api/relay/handed`, { d: k3b.d }, [['x-bridge-handoff', p3.deviceId], ['x-bridge-for-id', p3.deviceId], ['x-bridge-itself', '1']])
  ok(forged.json?.code === 'notItself' && !forged.json.link, '...nor with the headers Studio\'s own handoff carries (x-bridge-handoff, x-bridge-itself), which the proxy never passes on', forged)

  const p4 = await kept('Victim')
  const k4 = await keyFor()
  const h4 = await handoff(p4, rc, k4.d)
  const p4l = await pairWith(rc, k4, codeOf(h4.json?.link), 'Victim')
  ok(p4l.answered && (await devices(c)).some((d) => d.id === p4l.p.deviceId), 'control: another phone of Studio\'s is on Laptop', h4.json)
  const f = await p3.request('POST', `/m/${laptopAtStudio.id}/api/relay/handed/forget`, { for: p4.deviceId })
  const f2 = await requestWith(p3, 'POST', `/m/${laptopAtStudio.id}/api/relay/handed/forget`, { for: p4.deviceId }, [['x-bridge-handoff', p4.deviceId], ['x-bridge-itself', '1']])
  const o2 = await requestWith(p3, 'POST', `/m/${laptopAtStudio.id}/api/relay/handed/out`, { for: p4.deviceId }, [['x-bridge-handoff', p4.deviceId], ['x-bridge-itself', '1']])
  await sleep(500)
  ok(f.json?.code === 'notItself' && f2.json?.code === 'notItself' && (await devices(c)).some((d) => d.id === p4l.p.deviceId), 'one phone of Studio\'s can\'t remove another\'s pairing on Laptop through the proxy, header or not', [f, f2])
  ok(o2.json?.code === 'notItself' && !(await rowOf(c, p4l.p.deviceId))?.out && (await statusOf(p4l.p, 'GET', '/api/panes')) === 200, '...nor keep it out there (/handed/out, header or not)', o2)
  p3.close()
  p4.close()
  p4l.p.close?.()

  // ---------- a program on Laptop holding its key ----------
  await c.api('/remote/ask-first', { on: true })
  const p5 = await kept('Owner phone')
  const via5 = `${studioOnLaptop.id}/${p5.deviceId}`
  await p5.request('GET', `/m/${laptopAtStudio.id}/api/version`)
  await c.app('/remote/devices', { id: via5, allowed: true })
  const ctl = await phoneWith(rc, (await c.api('/relay/pair', {})).pairing.code, 'Agent device (code)')
  ok(ctl.answer?.status === 403, 'control: a Pair a device code a program makes there pairs a New device, kept out', ctl.answer)
  ctl.close?.()
  const ak = await keyFor()
  const spoof = await fetch(`${c.url}/api/relay/handed`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-bridge-relay': studioOnLaptop.id, 'x-bridge-for-id': p5.deviceId, 'x-bridge-for-kind': 'phone', 'x-bridge-handoff': p5.deviceId, 'x-bridge-itself': '1' }, body: JSON.stringify({ d: ak.d }) }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) }))
  ok(spoof.json?.code === 'notComputer' && !spoof.json.link, 'a program on Laptop saying it\'s Studio (x-bridge-relay, without the relay\'s proof) gets no code: only another computer asks', spoof)
  const spoofForget = await fetch(`${c.url}/api/relay/handed/forget`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-bridge-relay': studioOnLaptop.id, 'x-bridge-handoff': p4.deviceId, 'x-bridge-itself': '1' }, body: JSON.stringify({ for: p4.deviceId }) }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) }))
  ok(spoofForget.json?.code === 'notComputer' && (await devices(c)).some((d) => d.id === p4l.p.deviceId), '...nor removes a phone of Studio\'s there', spoofForget)
  await c.app('/remote/ask-first', { on: false })
  p5.close()

  // ---------- New on Desk, with Remote Screen and Preview off ----------
  await b.api('/settings', { remoteScreen: { on: false } }, 'PATCH')
  await b.api('/remote/ask-first', { on: true })
  const p6 = await kept('Newbie')
  const k6 = await keyFor()
  const h6 = await handoff(p6, rb, k6.d)
  ok(h6.status === 200 && !!h6.json?.link, 'control: Desk (Ask Here First on, Remote Screen and Preview off) hands a code', h6.json)
  const p6d = await pairWith(rb, k6, codeOf(h6.json?.link), 'Newbie')
  const acc = (await b.api('/remote')).access?.devices || []
  const viaRow = acc.find((d) => d.id === `${studioOnDesk.id}/${p6.deviceId}`)
  const directRow = acc.find((d) => d.id === p6d.p.deviceId)
  ok(viaRow?.fresh === true && directRow?.fresh === true, 'New on Desk as it comes through Studio, it\'s New when it pairs directly too (not let in)', { viaRow, directRow })
  await b.api('/settings', { remoteScreen: { on: true } }, 'PATCH')
  await sleep(500)
  const viaNow = await p6.request('GET', `/m/${deskAtStudio.id}/api/version`)
  const directNow = await p6d.p.request?.('GET', '/api/version').catch((e) => ({ error: e.message }))
  ok(viaNow.status === 403 && directNow?.status !== 200, 'Remote Screen and Preview on: it waits to be let in both ways', { via: viaNow.status, direct: directNow?.status ?? directNow })
  p6d.p.close?.()
  p6.close()

  // ---------- one phone, two ways: kept out either way on Laptop, it's out both ways ----------
  const n2 = await handed('Both Ways', c, rc, laptopAtStudio.id)
  const n2via = `${studioOnLaptop.id}/${n2.p.deviceId}`
  ok(n2.d.answered && (await statusOf(n2.p, 'GET', `/m/${laptopAtStudio.id}/api/panes`)) === 200, 'control: a phone of Studio\'s reaches Laptop directly and through Studio', n2.h.json)
  await c.app('/remote/devices', { id: n2.d.p.deviceId, allowed: false }) // its direct pairing unticked (as Block This Device on its session does)
  ok((await statusOf(n2.d.p, 'GET', '/api/panes')) === 403 && (await statusOf(n2.p, 'GET', `/m/${laptopAtStudio.id}/api/panes`)) === 403, 'its direct pairing unticked on Laptop, it\'s kept out through Studio too')
  ok((await handoff(n2.p, rc, (await keyFor()).d)).json?.code === 'notLetIn', '...and gets no new code')
  await c.app('/remote/devices', { id: n2.d.p.deviceId, allowed: true })
  ok((await statusOf(n2.d.p, 'GET', '/api/panes')) === 200 && (await statusOf(n2.p, 'GET', `/m/${laptopAtStudio.id}/api/panes`)) === 200, 'ticked again on Laptop, it\'s let in both ways')
  await c.app('/remote/devices', { id: n2via, allowed: false }) // unticked as it comes through Studio
  ok((await statusOf(n2.p, 'GET', `/m/${laptopAtStudio.id}/api/panes`)) === 403 && (await statusOf(n2.d.p, 'GET', '/api/panes')) === 403, 'unticked on Laptop as it comes through Studio, its direct pairing is kept out too')
  await c.app('/remote/devices', { id: n2via, allowed: true })
  ok((await statusOf(n2.d.p, 'GET', '/api/panes')) === 200, '...and let in again with it')
  n2.d.p.close?.()
  n2.p.close()

  // ---------- unticked on Studio: kept out of Laptop too ----------
  const p9 = await kept('Nine')
  const k9 = await keyFor()
  const h9 = await handoff(p9, rc, k9.d)
  const p9l = await pairWith(rc, k9, codeOf(h9.json?.link), 'Nine')
  ok(p9l.answered, 'control: the phone pairs with Laptop through Studio', h9.json)
  await a.app('/remote/devices', { id: p9.deviceId, allowed: false })
  const cut = await until(async () => { const r = await p9l.p.request('GET', '/api/panes').catch(() => null); return r?.status === 403 ? r : null }, 15000, 300)
  ok(!!cut, 'unticked on Studio, the phone is kept out of Laptop too, where it paired directly', cut)
  ok((await rowOf(c, p9l.p.deviceId))?.out === true, '...listed on Laptop as kept out')
  const settled = await until(() => machinesOf(a).every((m) => !(m.untick || []).includes(p9.deviceId)), 10000, 100)
  ok(!!settled && !machinesOf(a).some((m) => m.relay !== rc.url && (m.handed || []).includes(p9.deviceId)), '...told only to Laptop, the computer it was handed to, and nothing left waiting', machinesOf(a).map((m) => ({ relay: m.relay, untick: m.untick, handed: m.handed })))
  await a.app('/remote/devices', { id: p9.deviceId, allowed: true })
  await sleep(1000)
  ok((await p9l.p.request('GET', '/api/panes').catch(() => null))?.status === 403, 'ticked again on Studio, it stays out of Laptop: let back in only there')
  await c.app('/remote/devices', { id: p9l.p.deviceId, allowed: true })
  ok((await p9l.p.request('GET', '/api/panes').catch(() => null))?.status === 200, '...and let back in there')
  p9l.p.close?.()
  p9.close()

  // ---------- Laptop keeps Studio out ----------
  const p10 = await kept('Ten')
  const k10 = await keyFor()
  const h10 = await handoff(p10, rc, k10.d)
  const ten2 = await handed('Ten Two', c, rc, laptopAtStudio.id)
  const ten3 = await handed('Ten Three', c, rc, laptopAtStudio.id)
  const ten4 = await handed('Ten Four', c, rc, laptopAtStudio.id)
  ok(!!h10.json?.link && ten2.d.answered && ten3.d.answered && ten4.d.answered, 'control: a code for one phone of Studio\'s, and three paired with Laptop', [h10.json, ten2.h.json])
  await c.app('/remote/devices', { id: studioOnLaptop.id, allowed: false })
  ok((await p10.request('GET', `/m/${laptopAtStudio.id}/api/version`)).status === 403, 'control: Laptop keeps Studio out, so the phone through Studio is turned away')
  ok((await statusOf(ten3.d.p, 'GET', '/api/panes')) === 403, 'and a phone paired with Laptop through Studio is kept out with it (it came only through Studio)')
  const p10l = await pairWith(rc, k10, codeOf(h10.json?.link), 'Ten')
  ok(!p10l.answered && !(await devices(c)).some((d) => d.name === 'Ten'), 'a code Studio handed just before pairs nothing once Laptop keeps Studio out', p10l.p.refused || p10l.a)
  await a.you(`/relay/devices/${ten2.p.deviceId}`, null, 'DELETE')
  ok(!!(await until(async () => !(await devices(c)).some((d) => d.id === ten2.d.p.deviceId), 15000, 300)), 'Laptop keeping Studio out still hears Studio removed a phone of its, and forgets it')
  ok(forgets(a).every((m) => !m.forget.includes(ten2.p.deviceId)), '...with nothing left waiting on Studio', forgets(a))
  await a.app('/remote/devices', { id: ten4.p.deviceId, allowed: false })
  ok(!!(await until(async () => (await rowOf(c, ten4.d.p.deviceId))?.out === true, 15000, 300)), '...and that Studio unticked one (/handed/out), and keeps it out', await rowOf(c, ten4.d.p.deviceId))
  await c.app('/remote/devices', { id: studioOnLaptop.id, allowed: true })
  await online(a, 'Laptop')
  ok((await statusOf(ten3.d.p, 'GET', '/api/panes')) === 200, 'control: Studio let in again on Laptop, the phone paired through it is too')
  ok((await statusOf(ten4.d.p, 'GET', '/api/panes')) === 403, '...but not the one Studio unticked meanwhile')
  // (Let in again on each, so neither has a guardrail for what follows.)
  await a.app('/remote/devices', { id: ten4.p.deviceId, allowed: true })
  await c.app('/remote/devices', { id: ten4.d.p.deviceId, allowed: true })
  for (const x of [ten3, ten4]) { x.d.p.close?.(); x.p.close() }
  ten2.p.close()
  // ...and as it comes through Studio, unticked there: a code handed before pairs nothing.
  const p10c = await kept('Ten Five')
  const k10c = await keyFor()
  const h10c = await handoff(p10c, rc, k10c.d)
  await c.app('/remote/devices', { id: `${studioOnLaptop.id}/${p10c.deviceId}`, allowed: false })
  const p10cl = await pairWith(rc, k10c, codeOf(h10c.json?.link), 'Ten Five')
  ok(!!h10c.json?.link && !p10cl.answered, 'unticked on Laptop as it comes through Studio, a code handed before pairs nothing', p10cl.p.refused || p10cl.a)
  await c.app('/remote/devices', { id: `${studioOnLaptop.id}/${p10c.deviceId}`, allowed: true })
  for (const x of [p10, p10c]) x.close()

  // ---------- on Spare, which keeps a code that's cut off: what's checked as one is used ----------
  // Made before a cut (unticked, then ticked again, as it comes through Studio): pairs nothing, though
  // the code is still there and nothing else turns it away now.
  const y = await kept('Yankee')
  await y.request('GET', `/m/${spareAtStudio.id}/api/version`)
  const kY = await keyFor()
  const hY = await handoff(y, rd, kY.d)
  await s.app('/remote/devices', { id: `${studioOnSpare.id}/${y.deviceId}`, allowed: false })
  await s.app('/remote/devices', { id: `${studioOnSpare.id}/${y.deviceId}`, allowed: true })
  const yOld = await pairWith(rd, kY, codeOf(hY.json?.link), 'Yankee')
  ok(!!hY.json?.link && !yOld.answered && yOld.p.refused?.why === 'code-expired', 'a code made before the phone was cut off pairs nothing, though it\'s still there and the phone is let in again', yOld.p.refused || yOld.a)
  const kY2 = await keyFor()
  const yNew = await pairWith(rd, kY2, codeOf((await handoff(y, rd, kY2.d)).json?.link), 'Yankee')
  ok(yNew.answered, 'control: one made after pairs', yNew.a)
  yNew.p.close?.()
  y.close()
  // New on Spare as it comes through Studio (Ask Here First on): codes made while Remote Screen and
  // Preview is off. On, the first is turned away at its hello; the second says hello while it's off,
  // and is turned away as it pairs (its first sealed word), once it's on.
  await s.api('/settings', { remoteScreen: { on: false } }, 'PATCH')
  await s.api('/remote/ask-first', { on: true })
  const x = await kept('Xray')
  await x.request('GET', `/m/${spareAtStudio.id}/api/version`)
  const [kH, kP] = [await keyFor(), await keyFor()]
  const [hH, hP] = [await handoff(x, rd, kH.d), await handoff(x, rd, kP.d)]
  ok(!!hH.json?.link && !!hP.json?.link, 'control: Spare (Remote Screen and Preview off) hands two codes for a phone New there', [hH.json, hP.json])
  const atProve = await link(rd.url, { device: kP.device, code: codeOf(hP.json.link), name: 'Xray' }) // hello now, nothing more yet
  await s.api('/settings', { remoteScreen: { on: true } }, 'PATCH')
  const atHello = await pairWith(rd, kH, codeOf(hH.json.link), 'Xray')
  ok(!atHello.answered && atHello.p.refused?.why === 'code-expired', 'on now: the code is turned away at its hello (the phone isn\'t let in through Studio), though it\'s still there', atHello.p.refused || atHello.a)
  const proved = atProve.deviceId ? await atProve.request('GET', '/api/version').catch((e) => ({ error: e.message })) : { notWelcomed: atProve.refused || atProve.error }
  await sleep(500)
  ok(!!atProve.deviceId && proved?.status !== 200 && !(await devices(s)).some((d) => d.id === atProve.deviceId), 'welcomed while it was off, it isn\'t paired as it goes on once it\'s on (checked again as it pairs)', { proved, welcomed: !!atProve.deviceId })
  atProve.close?.()
  await s.app('/remote/ask-first', { on: false })
  x.close()
  // One phone's wrong passwords, a lockout apart, never add up to lock out every phone of Studio's.
  await s.app('/remote/password', { password: 'correct horse battery' })
  const att = await kept('Attacker')
  await att.request('GET', `/m/${spareAtStudio.id}/api/version`)
  await s.app('/remote/devices', { id: `${studioOnSpare.id}/${att.deviceId}`, allowed: true }).catch(() => {})
  const vic = await handed('Bystander Two', s, rd, spareAtStudio.id, studioOnSpare.id)
  ok(vic.d.answered, 'control: another phone of Studio\'s, let in on Spare, paired with it directly', vic.h.json)
  const rounds = []
  for (let r = 0; r < 4; r++) {
    rounds.push(await guess(att, 5, `/m/${spareAtStudio.id}/api/remote/view?source=screen:`))
    if (r < 3) await sleep(6500) // its own lockout over (15 minutes, really)
  }
  ok(rounds.every((x) => x.includes('error:locked')), 'control: the attacker locks itself out each round', rounds)
  await keepOn(s, vic.d.p)
  const vicDirect = await guess(vic.d.p, 0)
  const vicVia = await guess(vic.p, 0, `/m/${spareAtStudio.id}/api/remote/view?source=screen:`)
  const vicCode = await handoff(vic.p, rd, (await keyFor()).d)
  ok(vicDirect[0] === 'pw(left=5)' && vicVia[0] === 'pw(left=5)' && !!vicCode.json?.link, 'one phone\'s tries, four lockouts apart, don\'t lock out another phone of Studio\'s on Spare, either way, nor stop its code', { vicDirect, vicVia, code: vicCode.json?.code || 'link' })
  await s.app('/remote/password', { remove: true })
  for (const l of (await s.api('/remote')).access?.locks || []) await s.app(`/remote/locks/${encodeURIComponent(l.id)}/clear`, {}).catch(() => {})
  vic.d.p.close?.()
  for (const p of [att, vic.p]) p.close()

  // ---------- codes, so many at most ----------
  const pr = await kept('Busy')
  const asks = []
  for (let i = 0; i < 7; i++) asks.push(await handoff(pr, rd, (await keyFor()).d))
  ok(asks.slice(0, 6).every((x) => !!x.json?.link) && asks[6].json?.code === 'busy' && !asks[6].json.link, 'Spare hands one phone 6 codes in 10 minutes at most', asks.map((x) => x.json?.code || 'link'))
  for (let i = 0; i < 23; i++) await handoff(pr, rd, (await keyFor()).d)
  const lastAsk = await handoff(pr, rd, (await keyFor()).d)
  ok(lastAsk.json?.code === 'busy' && /asked Studio for 30 codes/.test(lastAsk.json.error || ''), 'and Studio asks for one phone 30 times in 10 minutes at most', lastAsk.json)
  pr.close()

  // ---------- removed and unticked on Studio while Laptop is off ----------
  const gone = await handed('Seven Gone', c, rc, laptopAtStudio.id)
  const outd = await handed('Seven Out', c, rc, laptopAtStudio.id)
  ok(gone.d.answered && outd.d.answered, 'control: two phones of Studio\'s on Laptop', [gone.h.json, outd.h.json])
  for (const x of [gone, outd]) x.d.p.close?.()
  c.stop()
  await until(async () => (await other(a, 'Laptop'))?.online === false, 30000, 300)
  await a.you(`/relay/devices/${gone.p.deviceId}`, null, 'DELETE')
  await a.app('/remote/devices', { id: outd.p.deviceId, allowed: false })
  const atLaptop = machinesOf(a).find((m) => m.relay === rc.url)
  ok(atLaptop?.forget?.includes(gone.p.deviceId) && atLaptop?.untick?.includes(outd.p.deviceId), 'Laptop off: Studio keeps both to tell it', atLaptop)
  ok(machinesOf(a).filter((m) => m.relay !== rc.url).every((m) => !(m.forget || []).length && !(m.untick || []).length), '...and nothing for Desk or Spare, which neither was handed to', machinesOf(a).map((m) => ({ relay: m.relay, forget: m.forget, untick: m.untick })))
  const untold = (await other(a, 'Laptop'))?.untold
  ok(untold?.removed?.includes('Seven Gone') && untold?.keptOut?.includes('Seven Out'), 'and the app on Studio says, by Laptop, which phones it hasn\'t heard of yet (to do there too)', untold)
  await c.restart()
  await until(async () => (await c.api('/relay').catch(() => null))?.online, 30000, 500)
  ok(!!(await until(async () => !(await devices(c)).some((d) => d.id === gone.d.p.deviceId), 40000, 500)), 'Laptop back: it forgets the phone removed on Studio')
  ok(!!(await until(async () => (await rowOf(c, outd.d.p.deviceId))?.out === true, 20000, 500)), '...and keeps out the one unticked there')
  ok(!!(await until(async () => !(await other(a, 'Laptop'))?.untold, 15000, 500)), '...and Studio\'s app no longer says it hasn\'t heard', (await other(a, 'Laptop'))?.untold)
  await a.app('/remote/devices', { id: outd.p.deviceId, allowed: true })
  await c.app('/remote/devices', { id: outd.d.p.deviceId, allowed: true })
  for (const x of [gone, outd]) x.p.close()

  // ---------- unlinked on Studio while Laptop is off ----------
  await online(a, 'Laptop')
  const p7 = await kept('Seven')
  const k7 = await keyFor()
  const h7 = await handoff(p7, rc, k7.d)
  const p7l = await pairWith(rc, k7, codeOf(h7.json?.link), 'Seven')
  p7l.p.close?.()
  ok(p7l.answered, 'control: a phone of Studio\'s on Laptop', h7.json)
  c.stop()
  await until(async () => (await other(a, 'Laptop'))?.online === false, 30000, 300)
  await a.you(`/machines/${laptopAtStudio.id}`, null, 'DELETE')
  await c.restart()
  await until(async () => (await c.api('/relay').catch(() => null))?.online, 30000, 500)
  const gone7 = await until(async () => !(await devices(c)).some((d) => d.id === p7l.p.deviceId) && !(await computerOn(c, ra)), 40000, 500)
  ok(!!gone7, 'Studio unlinked Laptop while it was off: back, Laptop forgets Studio and the phone that came through it', { phone: (await devices(c)).some((d) => d.id === p7l.p.deviceId), studio: !!(await computerOn(c, ra)) })
  const p7again = await linkAs(rc.url, { device: k7.device, hostKey: p7l.p.hostKey, name: 'Seven' })
  const a7 = await p7again.request?.('GET', '/api/version').catch((e) => ({ error: e.message }))
  ok(a7?.status !== 200, '...and the phone isn\'t answered there', a7 || p7again.refused)
  p7again.close?.()
  p7.close()

  // ---------- Spare unlinks Studio ----------
  const p11 = await kept('Eleven')
  const k11 = await keyFor()
  const h11 = await handoff(p11, rd, k11.d)
  ok(h11.status === 200 && !!h11.json?.link, 'control: Spare hands a code', h11.json)
  await s.you(`/machines/${(await other(s, 'Studio')).id}`, null, 'DELETE')
  const p11s = await pairWith(rd, k11, codeOf(h11.json?.link), 'Eleven')
  ok(!p11s.answered && !(await devices(s)).some((d) => d.name === 'Eleven'), 'Spare unlinked Studio: a code Studio handed just before (still there on Spare) pairs nothing', p11s.p.refused || p11s.a)
  p11.close()

  // ---------- kept out on Desk: not let back in through Studio ----------
  const p12 = await kept('Twelve')
  await p12.request('GET', `/m/${deskAtStudio.id}/api/version`)
  await b.app('/remote/devices', { id: `${studioOnDesk.id}/${p12.deviceId}`, allowed: true })
  const k12 = await keyFor()
  const h12 = await handoff(p12, rb, k12.d)
  const p12l = await pairWith(rb, k12, codeOf(h12.json?.link), 'Twelve')
  const kHeld = await keyFor()
  const hHeld = await handoff(p12, rb, kHeld.d)
  await b.app('/remote/devices', { id: p12l.p.deviceId, allowed: false })
  ok(p12l.answered && (await p12l.p.request('GET', '/api/panes')).status === 403, 'control: paired with Desk through Studio, then kept out on Desk', h12.json)
  const h12b = await handoff(p12, rb, (await keyFor()).d)
  ok(h12b.json?.code === 'notLetIn' && !h12b.json.link, 'kept out on Desk, Desk makes it no new code through Studio', h12b.json)
  const held = await pairWith(rb, kHeld, codeOf(hHeld.json?.link), 'Twelve')
  ok(!held.answered, '...and one it held from before pairs nothing', held.p.refused || held.a)
  ok((await rowOf(b, p12l.p.deviceId))?.out === true, 'the kept-out pairing stays on Desk, kept out (never replaced by a newer one)')
  // It removes itself (a phone may always unpair itself), then asks again.
  await p12l.p.request('DELETE', `/api/relay/devices/${encodeURIComponent(p12l.p.deviceId)}`)
  p12l.p.close?.()
  await until(async () => !(await devices(b)).some((d) => d.id === p12l.p.deviceId), 5000, 200)
  const h12c = await handoff(p12, rb, (await keyFor()).d)
  ok(['notLetIn', 'removedHere'].includes(h12c.json?.code) && !h12c.json.link, 'kept out, it removes itself from Desk: Desk still makes it no code through Studio', h12c.json)
  await b.app('/remote/devices', { id: `${studioOnDesk.id}/${p12.deviceId}`, allowed: true })
  const h12d = await handoff(p12, rb, (await keyFor()).d)
  ok(!!h12d.json?.link, 'let in on Desk again (as it comes through Studio): it\'s handed a code again', h12d.json)
  p12.close()

  // ---------- a code past its time ----------
  await sleep(Math.max(0, expAt + 21000 - Date.now()))
  const expired = await pairWith(rb, kExp, codeOf(exp.json?.link), 'Pocket')
  ok(!expired.answered && expired.p.refused?.why === 'code-expired', 'a code past its time pairs nothing', expired.p.refused || expired.a)

  // ---------- Studio stops using its relay ----------
  await b.app('/remote/ask-first', { on: false })
  const p8 = await kept('Eight')
  await p8.request('GET', `/m/${deskAtStudio.id}/api/version`)
  await b.app('/remote/devices', { id: `${studioOnDesk.id}/${p8.deviceId}`, allowed: true }).catch(() => {})
  const k8 = await keyFor()
  const h8 = await handoff(p8, rb, k8.d)
  const p8d = await pairWith(rb, k8, codeOf(h8.json?.link), 'Eight')
  p8d.p.close?.()
  ok(p8d.answered, 'control: a phone of Studio\'s on Desk', h8.json)
  await a.you('/relay/forget', {})
  ok(!(await devices(a)).some((d) => d.id === p8.deviceId), 'control: Studio stopped using its relay, forgetting its phones')
  ok(!!(await until(async () => !(await devices(b)).some((d) => d.id === p8d.p.deviceId), 20000, 300)), 'Desk forgets the phone that came through Studio too')
  const p8again = await linkAs(rb.url, { device: k8.device, hostKey: p8d.p.hostKey, name: 'Eight' })
  const a8 = await p8again.request?.('GET', '/api/version').catch((e) => ({ error: e.message }))
  ok(a8?.status !== 200, '...and doesn\'t answer it', a8 || p8again.refused)
  p8again.close?.()
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  for (const k of kits) console.log(k.log().slice(-2500))
} finally {
  for (const k of kits) k.stop()
  for (const r of relays) r.stop()
  await sleep(100)
}
process.exit(done().fail ? 1 : 0)
