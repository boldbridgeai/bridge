// What changes who may connect to or link with a computer is taken only from that computer itself:
// its own window, a phone paired with it, or another of your computers' own Bridge AI over their link
// (machines.js Link.call, proven by the relay). Never from a page or device going through another
// computer's /m/ proxy. Three Bridge AIs ("Studio", "Desk", "Laptop"), each on a relay of its own;
// Studio and Desk linked, each keeping the other; phones spoken for with the link client: Pocket
// (Studio's, kept), Tablet (Desk's, kept) and Stranger (paired with Desk, never kept), which reaches
// Studio through Desk. Each attack is refused, beside controls: the Stranger does reach Studio that
// way, and the same request from the computer itself still does what it's for.
//   (Before 3.23.2, through Desk's proxy, the Stranger got a code to link a computer with Studio and
//   paired with it as a kept computer; and unticked any device on Studio, computers too, getting
//   Studio's device list back. The rest below were open the same way.)
//   Checked: a code to link (invite), linking (as you, back, intro), an ask to link, unticking a
//   device (block: Studio's own phones only, never a computer; the answer says only ok), what's live
//   (heard), unlinking (unlinked), removing a computer, a move of your setup (backup), and a sign-in
//   (account offer); each also with the header that says it's the computer itself, sent by the phone.
//   And what goes out under your name on GitHub (Issues: a merge, a reply, whether review comments go
//   to agents by themselves), taken only from Studio's own window or a phone paired with Studio, kept:
//   never through Desk (a page in Desk's window, Tablet, the Stranger, a header saying a person
//   pressed), nor from a phone paired with Studio and not kept yet.
//   A device paired with Studio's own Pair a device code that says, sealed, it's a computer at Desk's
//   relay address (Posing), or says so once paired (Moving): Desk to nothing on Studio. It allows no
//   ask to link, says nothing as Desk of what's live, unticks nothing, hands no sign-in and unlinks
//   nothing; Studio lists it as no linked computer's; and saying Desk moved, with a key of its own,
//   moves Studio's link to Desk nowhere. (Before, each of these was taken as Desk's.) Nor does a phone
//   paired with Studio and not kept yet allow an ask to link (which pairs a computer kept).
//   Project memory: kept, edited or dropped only from Studio's own window or a phone kept on it (never
//   through Desk, nor a phone not kept yet); a project linked to a folder and Memory in Your Vault
//   turned back on only at Studio itself.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, startRelay, startAccounts, checks, until, sleep } from '../lib/harness.mjs'
import { linkAs } from '../lib/linkclient.mjs'
import { K, json, text, newKey, rawPublic, b64u } from '../../relay/web/link.js'

const { ok, done } = checks('computer-only-routes')
const relays = []
const kits = []
const phones = []
let acc = null
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: ${String(e.stack || e.message).split('\n').slice(0, 3).join(' | ')}`) } }
// What only another computer's own Bridge AI says (relayproof.js ITSELF), and what says which of its
// devices a request is for: a phone sending them gets nothing more for it.
const SAYS = [['x-bridge-itself', '1'], ['x-bridge-for', '1'], ['x-bridge-for-id', 'nobody'], ['x-bridge-for-kind', 'computer']]

const kitWith = async (name, rel) => {
  const k = await startKit(`only-${name.toLowerCase()}`, {
    window: true,
    config: { remoteScreen: { on: true }, account: acc.accountConfig },
    env: ({ data }) => { fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(rel.relayFile)); return { BRIDGE_COMPUTER_NAME: name, BRIDGE_LINK_PING_MS: '1500', BRIDGE_REMOTE_ICE: 'none', BRIDGE_TEST_SCREEN: 'fake' } },
  })
  kits.push(k)
  await k.api('/setup', { name: 'Tester' })
  return k
}
const other = async (k, name) => (await k.api('/machines')).machines.find((m) => m.name === name) || null
const online = (k, name, ms = 40000) => until(async () => (await other(k, name))?.online === true, ms, 300)
const devices = async (k) => (await k.api('/relay')).devices
const access = async (k, id) => (await k.api('/remote')).access.devices.find((d) => d.id === id) || null
const msg = (s, t) => s.msgs.find((m) => m.t === t)

// A phone paired through a relay: requests with whatever headers it likes, and WebSockets.
// about: what it says of itself, sealed (a computer at some relay address, say); device and hostKey:
// its key and the computer's, to connect again as the same device (with no code).
async function phone(rel, code, name, { about = { name }, device = null, hostKey = null } = {}) {
  const c = await linkAs(rel.url, { code, name, about, device, hostKey })
  if (!c.deviceId) throw new Error(`${name} didn't pair: ${JSON.stringify(c.refused || c.unanswered || c)}`)
  const by = new Map()
  let ids = 1000
  let live = true
  ;(async () => {
    while (live) {
      let r
      try { r = await c.next(3600_000) } catch (e) { if (/closed/.test(e.message)) break; continue }
      by.get(r.id)?.(r)
    }
  })()
  const request = (m, u, body, headers = []) => new Promise((resolve) => {
    const id = ids++
    let head = null
    let out = ''
    by.set(id, (r) => {
      if (r.kind === K.HEAD) head = json(r.body)
      else if (r.kind === K.BODY) out += text(r.body)
      else if (r.kind === K.ERR) { by.delete(id); resolve({ error: text(r.body) }) } else if (r.kind === K.END) {
        by.delete(id)
        let j = null
        try { j = JSON.parse(out) } catch { /* not JSON */ }
        resolve({ status: head?.s, json: j })
      }
    })
    ;(async () => {
      await c.send(K.REQ, id, { m, u, h: [['content-type', 'application/json'], ...headers], body: !!body })
      if (body) { await c.send(K.BODY, id, new TextEncoder().encode(JSON.stringify(body))); await c.send(K.END, id) }
    })()
  })
  const socket = (u) => {
    const id = ids++
    const s = { msgs: [], closed: null }
    by.set(id, (r) => {
      if (r.kind === K.WS_MSG && r.body[0] === 1) { try { s.msgs.push(JSON.parse(Buffer.from(r.body.subarray(1)).toString('utf8'))) } catch { /* not JSON */ } } else if (r.kind === K.WS_CLOSE) { s.closed = json(r.body); by.delete(id) }
    })
    s.close = () => c.send(K.WS_CLOSE, id, { c: 1000, r: '' }).catch(() => {})
    s.wait = (fn, ms = 10000) => until(async () => fn(s), ms, 30)
    c.send(K.WS_OPEN, id, { u })
    return s
  }
  const p = { id: c.deviceId, device: c.device, hostKey: c.hostKey, request, socket, stop: () => { live = false; c.close() } }
  phones.push(p)
  // (Paired once the computer has answered it.)
  const v = await request('GET', '/api/version')
  if (v.status !== 200) throw new Error(`${name} isn't answered: ${JSON.stringify(v)}`)
  return p
}

try {
  acc = await startAccounts('computer-only')
  const [ra, rb, rc] = [await startRelay('only-studio'), await startRelay('only-desk'), await startRelay('only-laptop')]
  relays.push(ra, rb, rc)
  const studio = await kitWith('Studio', ra)
  const desk = await kitWith('Desk', rb)
  const laptop = await kitWith('Laptop', rc)
  ok(!!(await until(async () => (await studio.api('/relay')).online && (await desk.api('/relay')).online && (await laptop.api('/relay')).online, 20000)), 'each is connected to its own relay')
  await studio.you('/machines', { link: (await desk.api('/relay/pair', {})).pairing.link })
  ok(!!(await online(studio, 'Desk')) && !!(await online(desk, 'Studio')), 'Studio and Desk linked, both ways')
  // (Studio linked with Desk's code, so it's New on Desk until kept there.)
  for (const [k, r] of [[desk, ra], [studio, rb]]) {
    const d = (await devices(k)).find((x) => x.kind === 'computer' && x.relay === r.url)
    if (d?.fresh) await k.you(`/relay/devices/${d.id}/keep`, {})
  }
  const S = await other(desk, 'Studio') // Studio as Desk lists it: /m/<S.id>/ on Desk
  const via = (p) => `/m/${S.id}${p}`
  const deskOnStudio = (await devices(studio)).find((d) => d.kind === 'computer' && d.relay === rb.url)
  // A page in Desk's own window, going through Desk to Studio.
  const deskWindow = (p, body, method = 'POST') => fetch(`${desk.url}${via(p)}`, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) }))
  const pocket = await phone(ra, (await studio.api('/relay/pair', {})).pairing.code, 'Pocket')
  await studio.you(`/relay/devices/${pocket.id}/keep`, {})
  const tablet = await phone(rb, (await desk.api('/relay/pair', {})).pairing.code, 'Tablet')
  await desk.you(`/relay/devices/${tablet.id}/keep`, {})
  const x = await phone(rb, (await desk.api('/relay/pair', {})).pairing.code, 'Stranger')
  // Paired with Studio's own Pair a device code, saying (sealed, as a computer does) it's a computer at
  // Desk's relay address: Posing. And Moving, paired the same way at an address of its own (another
  // relay), which says Desk's address once it's paired, as a computer that moved would.
  const elsewhere = await startRelay('only-elsewhere')
  relays.push(elsewhere)
  const asDesk = { name: 'Desk', kind: 'computer', relay: rb.url, forDevices: true }
  const posing = await phone(ra, (await studio.api('/relay/pair', {})).pairing.code, 'Desk', { about: asDesk })
  const first = await phone(ra, (await studio.api('/relay/pair', {})).pairing.code, 'Spare Mac', { about: { ...asDesk, name: 'Spare Mac', relay: elsewhere.url } })
  first.stop()
  const moving = await phone(ra, null, 'Spare Mac', { about: { ...asDesk, name: 'Spare Mac' }, device: first.device, hostKey: first.hostKey })
  // (What another computer's own Bridge AI sends with each request: relayproof.js ITSELF.)
  const IT = [['x-bridge-itself', '1']]
  // Turned away by the route's own gate (its words; 403, or 502 as most of the API says any refusal),
  // with nothing of Studio's in the answer.
  const GATE = /^(Do this in Bridge AI on Studio itself|Only another of your computers|Only that device says this|Only a phone paired with this computer)/
  const refused = (r) => [403, 502].includes(r.status) && GATE.test(r.json?.error || '') && !r.json?.link && !r.json?.devices && !r.json?.access && !r.json?.machine

  await part('the Stranger reaches Studio through Desk', async () => {
    const v = await x.request('GET', via('/api/version'))
    const panes = await x.request('GET', via('/api/panes'))
    ok(v.status === 200 && !!v.json?.version && panes.status === 200, 'control: the Stranger, paired with Desk and never kept, reaches Studio through Desk, its agents too', [v.status, panes.status])
  })

  // ---------- a code to link a computer with Studio ----------
  await part('invite', async () => {
    const tries = [await x.request('POST', via('/api/machines/invite'), {}), await x.request('POST', via('/api/machines/invite'), {}, SAYS), await deskWindow('/api/machines/invite', {})]
    ok(tries.every(refused), 'through Desk, no code to link a computer with Studio: not for the Stranger (saying it\'s Desk itself or not), nor a page in Desk\'s window', tries)
    const own = await studio.api('/machines/invite', {})
    ok(/#pair=/.test(own.link || ''), 'control: Studio itself makes one', own)
  })

  // ---------- linking Studio with another computer ----------
  await part('link', async () => {
    const link = (await laptop.api('/relay/pair', {})).pairing.link
    const tries = []
    for (const v of [undefined, 'back', 'intro']) tries.push(await x.request('POST', via('/api/machines'), { link, ...(v ? { via: v } : {}) }))
    tries.push(await x.request('POST', via('/api/machines'), { link, via: 'back' }, SAYS))
    tries.push(await deskWindow('/api/machines', { link, via: 'intro' }))
    await sleep(1500)
    ok(tries.every(refused) && !(await other(studio, 'Laptop')) && !(await devices(laptop)).some((d) => d.kind === 'computer'), 'through Desk, Studio isn\'t linked with another computer: as you, linking back or introducing, from the Stranger or a page in Desk\'s window', tries.map((r) => [r.status, r.json?.error]))
    await laptop.api('/relay/pair', { stop: true })
  })

  // ---------- a computer asking to link with Studio ----------
  await part('asks', async () => {
    await laptop.you('/machines/ask', { relay: ra.url, name: 'Studio' })
    const ask = await until(async () => (await studio.api('/machines')).asks.find((a) => a.name === 'Laptop'), 20000, 300)
    ok(!!ask, 'setup: Laptop asks to link with Studio', ask)
    const tries = [await x.request('POST', via(`/api/machines/asks/${ask.id}`), { allow: true }), await x.request('POST', via(`/api/machines/asks/${ask.id}`), { allow: true }, SAYS), await deskWindow(`/api/machines/asks/${ask.id}`, { allow: true })]
    await sleep(1000)
    ok(tries.every(refused) && (await studio.api('/machines')).asks.some((a) => a.id === ask.id) && !(await devices(studio)).some((d) => d.relay === rc.url || d.name === 'Laptop'), 'through Desk, it isn\'t allowed: still waiting, and Laptop isn\'t paired with Studio', tries)
    const posed = [await posing.request('POST', `/api/machines/asks/${ask.id}`, { allow: true }, IT), await moving.request('POST', `/api/machines/asks/${ask.id}`, { allow: true }, IT)]
    await sleep(500)
    ok(posed.every(refused) && (await studio.api('/machines')).asks.some((a) => a.id === ask.id) && !(await devices(studio)).some((d) => d.name === 'Laptop'), 'nor by a device that says it\'s Desk, paired with Studio\'s own code (Posing, Moving): still waiting', posed)
    // Allowed, it's a computer you've kept: never by a phone paired a moment ago and not kept yet.
    const newcomer = await phone(ra, (await studio.api('/relay/pair', {})).pairing.code, 'Newcomer')
    const byNew = await newcomer.request('POST', `/api/machines/asks/${ask.id}`, { allow: true })
    ok([403, 502].includes(byNew.status) && /^Keep this device in Bridge AI on Studio first/.test(byNew.json?.error || '') && (await studio.api('/machines')).asks.some((a) => a.id === ask.id), 'nor by a phone paired with Studio and not kept yet, which is told to keep it first: still waiting', byNew)
    newcomer.stop()
    await studio.api(`/relay/devices/${newcomer.id}`, null, 'DELETE')
    // Allowed on Studio: Laptop links back (Laptop itself), and Studio introduces it to Desk with a
    // code Studio itself asks Desk for (invite), which Laptop takes (intro) and links back with.
    await studio.you(`/machines/asks/${ask.id}`, { allow: true })
    ok(!!(await online(studio, 'Laptop', 60000)) && !!(await online(laptop, 'Studio')), 'control: allowed on Studio itself, Laptop and Studio link, both ways (Laptop itself linking back)')
    ok(!!(await online(desk, 'Laptop', 60000)) && !!(await online(laptop, 'Desk', 60000)), 'control: Studio itself introduces Laptop to Desk, with a code from Desk: linked both ways')
  })

  // ---------- unticking a device on Studio ----------
  await part('block', async () => {
    const laptopOnStudio = (await devices(studio)).find((d) => d.kind === 'computer' && d.relay === rc.url)
    const ids = [pocket.id, laptopOnStudio.id, deskOnStudio.id]
    const tries = []
    for (const id of ids) {
      tries.push(await x.request('POST', via('/api/remote/devices/block'), { id }))
      tries.push(await x.request('POST', via('/api/remote/devices/block'), { id }, SAYS))
    }
    tries.push(await deskWindow('/api/remote/devices/block', { id: pocket.id }))
    tries.push(await pocket.request('POST', '/api/remote/devices/block', { id: pocket.id }, SAYS))
    ok(tries.every(refused), 'through Desk, no device is unticked on Studio: not Pocket, Laptop or Desk, from the Stranger or a page in Desk\'s window; nor by Pocket itself saying it\'s a computer; and no answer carries Studio\'s list', tries)
    const rows = await Promise.all(ids.map((id) => access(studio, id)))
    ok(rows.every((d) => d && d.out !== true && d.allowed !== false) && (await pocket.request('GET', '/api/panes')).status === 200 && (await other(studio, 'Laptop'))?.online, 'each still may connect to Studio', rows)
  })

  // ---------- Block This Device from Studio itself, for a phone that came through Desk ----------
  await part('block, from the computer itself', async () => {
    const v = tablet.socket(via('/api/remote/view?source=screen:'))
    await v.wait((s) => msg(s, 'hello') || msg(s, 'error') || s.closed)
    const s = await until(async () => (await studio.api('/remote')).sessions.find((y) => y.for === 'Tablet'), 8000, 100)
    ok(!!msg(v, 'hello') && !!s, 'setup: Tablet views Studio\'s screen through Desk', [v.msgs, s])
    const told = await until(async () => (await desk.api('/remote/live')).list.find((y) => y.machine === S.id && y.for === 'Tablet'), 10000, 200)
    ok(!!told, 'control: Studio itself tells Desk what\'s live there (heard)', (await desk.api('/remote/live')).list)
    const byProg = await studio.api(`/remote/sessions/${s.id}/end`, { block: true }).then(() => 200, (e) => [e.status, e.j?.code])
    ok(String(byProg) === '403,person' && (await studio.api('/remote')).sessions.some((y) => y.id === s.id), 'Block This Device by a program with the key: refused, and nothing ended', byProg)
    const r = await studio.app(`/remote/sessions/${s.id}/end`, { block: true })
    const row = await until(async () => { const d = await access(desk, tablet.id); return d?.allowed === false ? d : null }, 8000, 200)
    ok(r.ok === true && !!row, 'control: Block This Device on Studio: Studio itself has Desk untick Tablet there (block)', [r, await access(desk, tablet.id)])
    const studioOnDesk = (await devices(desk)).find((d) => d.kind === 'computer' && d.relay === ra.url)
    ok((await tablet.request('GET', '/api/panes')).status === 403 && (await access(desk, studioOnDesk.id))?.allowed !== false, 'so Tablet gets nothing of Desk\'s, and Studio is still let in on Desk')
    await desk.app('/remote/devices', { id: tablet.id, allowed: true })
  })

  // ---------- what's live on a computer ----------
  await part('heard', async () => {
    const fake = { sessions: [{ id: 'fake', by: { name: 'Nobody', kind: 'phone' }, started: new Date().toISOString() }], asks: [] }
    const tries = [await x.request('POST', via('/api/remote/heard'), fake), await x.request('POST', via('/api/remote/heard'), fake, SAYS), await deskWindow('/api/remote/heard', fake), await pocket.request('POST', '/api/remote/heard', fake, SAYS)]
    await sleep(500)
    ok(tries.every(refused) && !(await studio.api('/remote/live')).list.some((y) => y.by?.name === 'Nobody'), 'through Desk, nothing is said to Studio as Desk\'s word of what\'s live there (nor by Pocket saying it\'s a computer)', tries)
  })

  // ---------- a device that says it's at Desk's relay address ----------
  // Studio takes a computer's relay address from that computer itself only: Desk's is Desk's because
  // Desk linked back with a code from there, or took the one Studio handed it over their link. A device
  // that only says it (Posing, as it paired; Moving, once paired) is Desk to nothing on Studio: not
  // what's live there, unticking, a sign-in, unlinking Desk; nor is Desk's Remove on its row in Studio.
  await part('says it\'s at Desk\'s address', async () => {
    const before = await other(studio, 'Desk')
    const fake = { sessions: [{ id: 'posed', by: { name: 'Somebody', kind: 'phone' }, started: new Date().toISOString() }], asks: [] }
    const tries = []
    for (const p of [posing, moving]) {
      tries.push(await p.request('POST', '/api/remote/heard', fake, IT))
      tries.push(await p.request('POST', '/api/remote/devices/block', { id: pocket.id }, IT))
      tries.push(await p.request('POST', '/api/account/offer', { grant: 'x' }, IT))
      tries.push(await p.request('POST', '/api/machines/unlinked', { relay: rb.url }, IT))
    }
    await sleep(1000)
    ok(tries.every(refused), 'a device that says it\'s at Desk\'s address gets nothing of Desk\'s on Studio: no word of what\'s live, no unticking, no sign-in, no unlinking', tries.map((r) => [r.status, r.json?.error]))
    const rows = (await studio.api('/machines')).newDevices
    ok(!(await studio.api('/remote/live')).list.some((y) => y.by?.name === 'Somebody') && (await access(studio, pocket.id))?.allowed !== false && (await other(studio, 'Desk'))?.state === 'linked' && !(await studio.api('/account')).signedIn, 'so nothing changed: nothing said as live, Pocket still let in, Desk still linked, Studio not signed in')
    ok([posing, moving].every((p) => { const r = rows.find((y) => y.id === p.id); return r && r.machine === null && r.relay === null }), 'and Studio lists each as a new device of no linked computer\'s, so its Remove leaves Desk linked', rows)
    // Connecting again saying Desk moved to another relay, with a key of its own there: Studio still
    // reaches Desk where it is, with Desk's own key.
    posing.stop()
    const key = b64u(await rawPublic(await newKey(true)))
    const again = await phone(ra, null, 'Desk', { about: { ...asDesk, relay: elsewhere.url, host: key }, device: posing.device, hostKey: posing.hostKey })
    await sleep(2500)
    const after = await other(studio, 'Desk')
    ok(after?.relay === rb.url && after.safety === before.safety && !!(await online(studio, 'Desk', 15000)), 'and saying Desk moved, with a key of its own, it takes Studio\'s link to Desk nowhere: Desk is reached at its own address, with its own key', [before?.relay, before?.safety, after?.relay, after?.safety, after?.online])
    for (const p of [again, moving]) { p.stop(); await studio.you(`/relay/devices/${p.id}`, null, 'DELETE') }
  })

  // ---------- removing a computer, unlinking ----------
  await part('remove and unlinked', async () => {
    const tries = [
      await x.request('DELETE', via(`/api/relay/devices/${deskOnStudio.id}`)), await x.request('DELETE', via(`/api/relay/devices/${deskOnStudio.id}`), null, SAYS), await deskWindow(`/api/relay/devices/${deskOnStudio.id}`, null, 'DELETE'),
      await x.request('POST', via('/api/machines/unlinked'), { relay: rb.url }), await x.request('POST', via('/api/machines/unlinked'), { relay: rb.url }, SAYS), await deskWindow('/api/machines/unlinked', { relay: rb.url }),
    ]
    await sleep(1000)
    ok(tries.every(refused) && (await devices(studio)).some((d) => d.id === deskOnStudio.id) && (await other(studio, 'Desk'))?.state === 'linked', 'through Desk, Studio neither removes Desk nor unlinks it', tries)
    const spare = await phone(ra, (await studio.api('/relay/pair', {})).pairing.code, 'Spare')
    const gone = await spare.request('DELETE', `/api/relay/devices/${spare.id}`)
    ok(gone.status === 200 && !(await devices(studio)).some((d) => d.id === spare.id), 'control: a phone still removes itself', gone)
  })

  // ---------- a move of your setup ----------
  await part('backup', async () => {
    const tries = [
      await x.request('POST', via('/api/backup/incoming'), { id: 'fake', payload: { v: 1, bots: [], connections: [], routines: [] } }), await x.request('POST', via('/api/backup/incoming'), { id: 'fake', payload: {} }, SAYS),
      await deskWindow('/api/backup/incoming', { id: 'fake', payload: {} }),
      await x.request('POST', via('/api/backup/moved'), { id: 'fake' }), await x.request('POST', via('/api/backup/return'), { id: 'fake' }),
    ]
    ok(tries.every(refused) && !(await studio.api('/backup')).incoming.length, 'through Desk, nothing is said to Studio as Desk\'s move of its setup', tries)
    const mv = await desk.api('/backup/move', { to: S.id })
    const inc = await until(async () => (await studio.api('/backup')).incoming.find((y) => y.from === 'Desk'), 15000, 300)
    ok(!!inc, 'control: Desk itself moves its setup to Studio, and it waits there to be applied (incoming)', mv)
    if (inc) await studio.api('/backup/discard', { id: inc.id })
  })

  // ---------- a sign-in ----------
  await part('account offer', async () => {
    const email = 'sam@example.com'
    await desk.api('/account/code', { email })
    const code = await until(() => acc.code(email), 10000, 200)
    await desk.api('/account/verify', { email, code })
    ok((await desk.api('/account')).signedIn, 'setup: Desk is signed in')
    const tries = [await x.request('POST', via('/api/account/offer'), { grant: 'x' }), await x.request('POST', via('/api/account/offer'), { grant: 'x' }, SAYS), await deskWindow('/api/account/offer', { grant: 'x' })]
    ok(tries.every((r) => refused(r) && /^Only another of your computers hands/.test(r.json.error)) && !(await studio.api('/account')).signedIn, 'through Desk, Studio takes no sign-in', tries)
    const r = await desk.you('/account/others', { ids: [S.id] })
    const st = await studio.api('/account')
    ok(r.results?.[0]?.ok === true && st.signedIn && st.account?.email === email, 'control: Desk itself signs Studio in too', [r.results, st.signedIn])
  })

  // ---------- GitHub: a merge, a reply, review comments by themselves ----------
  await part('issues', async () => {
    const NOT = /^That's done in the Bridge AI app on this computer, or on a phone paired with it/
    const merge = { repo: 'github.com/acme/app', number: 1, method: 'squash', head: 'abcdef1', base: 'main' }
    const asks = [['POST', '/api/issues/pr/merge', merge], ['POST', '/api/issues/pr/reply', { repo: 'github.com/acme/app', number: 1, text: 'hi' }], ['POST', '/api/issues/settings', { autoComments: false }]]
    const PERSON = [['x-bridge-person', 'window'], ...SAYS]
    const fresh = await phone(ra, (await studio.api('/relay/pair', {})).pairing.code, 'Fresh')
    const tries = []
    for (const [m, u, body] of asks) {
      tries.push(await x.request(m, via(u), body), await x.request(m, via(u), body, PERSON), await tablet.request(m, via(u), body), await tablet.request(m, via(u), body, PERSON), await deskWindow(u, body), await fresh.request(m, u, body), await fresh.request(m, u, body, PERSON))
    }
    ok(tries.every((r) => r.status === 403 && NOT.test(r.json?.error || '')), 'through Desk none of them is taken (the Stranger, Tablet kept on Desk, a page in Desk\'s window, with or without a header saying a person pressed), nor from a phone paired with Studio and not kept yet: 403, saying where', tries.map((r) => [r.status, r.json?.error]))
    const own = await pocket.request('POST', '/api/issues/settings', { autoComments: true })
    const mergeFromPocket = await pocket.request('POST', '/api/issues/pr/merge', merge)
    ok(own.status === 200 && own.json?.autoComments === true && !NOT.test(mergeFromPocket.json?.error || ''), 'control: Pocket, kept on Studio, may (its merge goes on to what\'s asked of the repository)', [own, mergeFromPocket])
    fresh.stop()
  })

  // ---------- project memory (BR-299, BR-301, BR-304) ----------
  // Keeping, editing and dropping memory: from Studio's own window or a phone paired with Studio and
  // kept; never through Desk, nor a phone not kept yet. Linking a project to a folder and turning
  // Memory in Your Vault back on: at Studio itself only, not from a phone.
  await part('project memory', async () => {
    const dir = path.join(studio.home, 'code', 'atlas')
    fs.mkdirSync(dir, { recursive: true })
    await studio.api('/projects', { path: dir })
    const a = await studio.api('/memory/propose', { where: dir, type: 'decision', title: 'Ship the export in January', body: 'Decided with Dana.' })
    const b = await studio.api('/memory/propose', { where: dir, type: 'fact', title: 'Billing runs nightly', body: 'At 02:00.' })
    const s = a.note.scope
    const keep = (n) => `/api/memory/review/${s}/${n.note.id}/keep`
    const fresh = await phone(ra, (await studio.api('/relay/pair', {})).pairing.code, 'Fresh')
    const tries = [await x.request('POST', via(keep(a)), {}), await tablet.request('POST', via(keep(a)), {}), await deskWindow(keep(a), {}), await fresh.request('POST', keep(a), {}), await fresh.request('POST', `/api/memory/review/${s}/${b.note.id}/drop`, {})]
    ok(tries.every((r) => r.status === 403) && (await studio.api('/memory/review')).count === 2, 'keep and drop: not through Desk (the Stranger, Tablet, Desk\'s window), nor from a phone paired with Studio and not kept yet; both still waiting', tries.map((r) => [r.status, r.json?.error]))
    const kept = await pocket.request('POST', keep(a), {})
    ok(kept.status === 200 && kept.json?.note?.kept_from === 'phone', 'control: Pocket, kept on Studio, keeps it, from the phone', kept)
    const pid = s.slice(2)
    const link = await pocket.request('POST', `/api/memory/projects/${pid}/link`, { path: dir })
    ok(link.status === 403, 'linking a project to a folder: not from the phone', link)
    await studio.api('/settings', { obsidianSync: { memory: false } }, 'PATCH')
    const back = await pocket.request('PATCH', '/api/settings', { obsidianSync: { memory: true } })
    const off = await pocket.request('PATCH', '/api/settings', { obsidianSync: { memory: false } })
    ok(back.status === 403 && off.status === 200, 'Memory in Your Vault: turned back on only at Studio itself (off from anywhere)', [back.status, off.status])
    fresh.stop()
  })

  // ---------- unlinking, from the computer itself ----------
  await part('unlinked, from the computer itself', async () => {
    await desk.you(`/machines/${(await other(desk, 'Laptop')).id}`, null, 'DELETE')
    ok(!!(await until(async () => !(await other(laptop, 'Desk')) && !(await devices(laptop)).some((d) => d.relay === rb.url), 15000, 300)), 'control: Desk itself unlinks Laptop, and Laptop forgets Desk too (unlinked)')
  })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  for (const k of kits) console.log(k.log().slice(-2500))
} finally {
  for (const p of phones) p.stop()
  for (const k of kits) k.stop()
  for (const r of relays) r.stop()
  acc?.stop()
  await sleep(100)
}
process.exit(done().fail ? 1 : 0)
