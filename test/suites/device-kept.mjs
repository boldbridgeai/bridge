// Who keeps a device. A program with this computer's key, or a browser tab, can pair a phone or link a
// computer, and that's all: Keep, Allow and a computer that's one of yours take the app's own window or
// a phone kept here already; on a server with no app, its own signed-in page. Until it's kept, a device
// does what a program here can and no more: no screen, no Computer Use, no answer to what's asked of you.
//   Before: a program paired a phone, kept it, and was you wherever Bridge AI asks for you; it could name
//   a kept phone of yours and take its place as this computer moved; and a computer it linked, or asked
//   a code for, counted as kept at once.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, startRelay, checks, until, sleep, asPerson } from '../lib/harness.mjs'
import { linkAs } from '../lib/linkclient.mjs'
import { K, json, text } from '../../relay/web/link.js'

const { ok, done } = checks('device-kept')
const relays = []
const kits = []
const links = []
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: ${String(e.stack || e.message).split('\n').slice(0, 3).join(' | ')}`) } }
const kitWith = async (name, { window = true } = {}) => {
  const rel = await startRelay(`kept-${name.toLowerCase()}`)
  relays.push(rel)
  const k = await startKit(`kept-${name.toLowerCase()}`, {
    window,
    config: { remoteScreen: { on: true } },
    env: ({ data }) => { fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(rel.relayFile)); return { BRIDGE_COMPUTER_NAME: name, BRIDGE_REMOTE_ICE: 'none', BRIDGE_TEST_SCREEN: 'fake' } },
  })
  kits.push(k)
  await k.api('/setup', { name: 'Tester' })
  k.rel = rel
  return k
}
const tried = (p) => p.then((r) => ({ status: 200, r }), (e) => ({ status: e.status, code: e.j?.code || e.code, said: e.message }))
const devices = async (k) => (await k.api('/relay')).devices
const device = async (k, id) => (await devices(k)).find((d) => d.id === id) || null
const codeOf = async (k) => (await k.api('/relay/pair', {})).pairing.code
// A phone (or a computer: about) paired with a kit's code, listed there, not kept.
const pair = async (k, name, { about = { name }, code = null } = {}) => {
  const c = await linkAs(k.rel.url, { code: code || await codeOf(k), name, about })
  links.push(c)
  if (!c.deviceId) return c
  await until(() => device(k, c.deviceId), 10000, 100)
  return c
}
const keep = (id) => `/relay/devices/${id}/keep`
// The screen asked for by a phone: the first thing it's told.
const view = async (c) => {
  const id = 9001
  await c.send(K.WS_OPEN, id, { u: '/api/remote/view?source=screen:' })
  for (;;) {
    const r = await c.next(10000)
    if (r.id !== id) continue
    if (r.kind === K.WS_MSG && r.body[0] === 1) { const m = json(r.body.subarray(1)); c.send(K.WS_CLOSE, id, { c: 1000, r: '' }).catch(() => {}); return m }
    if (r.kind === K.WS_CLOSE || r.kind === K.ERR) return { closed: text(r.body) }
  }
}
const PERSON = /^(Keep|Allow) it in the Bridge AI app on \w+, or on a phone it already keeps\. Not from a browser tab, a program or an agent\.$/

try {
  const [studio, desk, home] = [await kitWith('Studio'), await kitWith('Desk'), await kitWith('Home', { window: false })]
  ok(!!(await until(async () => (await Promise.all(kits.map((k) => k.api('/relay')))).every((x) => x.online), 20000)), 'each is connected to its relay')
  const tab = asPerson(studio, { cookieOnly: true })
  let mine = null

  await part('Keep', async () => {
    const c = await pair(studio, 'Pocket')
    ok((await device(studio, c.deviceId))?.fresh === true, 'setup: a program pairs a phone: New, not kept', await device(studio, c.deviceId))
    const no = [await tried(studio.api(keep(c.deviceId), {})), await tried(tab(keep(c.deviceId), {}))]
    ok(no.every((r) => r.status === 403 && r.code === 'person' && PERSON.test(r.said)) && (await device(studio, c.deviceId))?.fresh === true, 'a program with the key can\'t keep it, nor a browser tab: refused, saying where you do, and it stays New', no)
    const other = await pair(studio, 'Second')
    const itself = await c.request('POST', `/api${keep(c.deviceId)}`, {})
    const byNew = await c.request('POST', `/api${keep(other.deviceId)}`, {})
    ok(itself.status === 403 && byNew.status === 403 && byNew.json?.code === 'keep' && /^Keep this phone in Bridge AI on Studio first/.test(byNew.json.error) && (await devices(studio)).filter((d) => d.fresh).length === 2, 'nor the phone itself, nor one not kept keeping another', [itself, byNew])
    await studio.you(keep(c.deviceId), {})
    ok(!(await device(studio, c.deviceId)).fresh, 'control: the app\'s own window keeps it')
    const byKept = await c.request('POST', `/api${keep(other.deviceId)}`, {})
    ok(byKept.status === 200 && !(await device(studio, other.deviceId)).fresh, 'control: a phone it keeps keeps another', byKept)
    mine = c
  })

  await part('a phone not kept', async () => {
    const c = await pair(studio, 'New Phone')
    const seen = await view(c)
    ok(seen?.t === 'error' && seen.code === 'device' && seen.why === 'Keep New Phone in Bridge AI on Studio first, where it says it paired.', 'it sees nothing of the screen, and is told to be kept first', seen)
    const use = await c.request('POST', '/api/screen-pilot/start', { prompt: 'Open Notes' })
    ok(use.status === 403 && /Keep New Phone in Bridge AI on Studio first/.test(use.json?.error || ''), 'nor does it use Computer Use, told the same', use)
    await studio.you('/remote/control-question', { open: true, since: Date.now() })
    const said = await c.request('POST', '/api/remote/control-answer', { on: true })
    ok(said.status === 403 && said.json?.code === 'keep', 'nor answer for you what the app asks of your phones', said)
    ok((await c.request('GET', '/api/fleet')).status === 200, 'control: what a program here can do, it can')
    await studio.you(keep(c.deviceId), {})
    const after = await view(c)
    ok(after && !(after.t === 'error' && after.code === 'device'), 'control: kept, it\'s let in to the screen', after)
  })

  await part('a code for a computer that moved', async () => {
    const key = () => JSON.parse(fs.readFileSync(path.join(studio.data, 'relay.json'), 'utf8')).devices.find((d) => d.id === mine.deviceId)?.key
    const was = key()
    const named = await fetch(`${studio.url}/api/relay/move`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-bridge-relay': mine.deviceId }, body: '{}' }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) }))
    ok(named.status !== 200 && !named.json?.link, 'a program that only names a phone you kept gets no code to be it', named)
    const own = await mine.request('POST', '/api/relay/move', {})
    ok(own.status === 200 && /#pair=/.test(own.json?.link || '') && key() === was, 'control: the phone itself does', own)
    const c = await pair(studio, 'Passing')
    const code = /#pair=([^&]+)/.exec((await c.request('POST', '/api/relay/move', {})).json?.link || '')?.[1]
    // (Its code taken, and the phone removed before it says who it is.)
    const back = await linkAs(studio.rel.url, { code, name: 'Passing' })
    links.push(back)
    await c.request('DELETE', `/api/relay/devices/${c.deviceId}`)
    await until(async () => !(await device(studio, c.deviceId)), 5000, 100)
    await back.send?.(K.ABOUT, 0, { name: 'Passing' })
    await sleep(1000)
    ok(!!code && !!back.deviceId && !(await devices(studio)).some((d) => d.name === 'Passing'), 'and a phone removed meanwhile doesn\'t come back as one you kept with the code it had', { code: !!code, back: back.refused || back.unanswered || back.deviceId, devices: (await devices(studio)).map((d) => [d.name, d.fresh]) })
  })

  await part('a computer a program links', async () => {
    const got = async (inv, name) => { const c = await pair(studio, name, { about: { name, kind: 'computer' }, code: /#pair=([^&]+)/.exec(inv.link)[1] }); return device(studio, c.deviceId) }
    const byProgram = await got(await studio.api('/machines/invite', {}), 'Shed')
    ok(byProgram?.kind === 'computer' && byProgram.fresh === true, 'with a code a program asked for, the computer is New until you keep it', byProgram)
    const byYou = await got(await studio.you('/machines/invite', {}), 'Attic')
    ok(byYou?.kind === 'computer' && !byYou.fresh, 'control: with one the app\'s window asked for, it\'s one of yours', byYou)
    // It asks to link, and only you allow it.
    await desk.you('/machines/ask', { relay: studio.rel.url, name: 'Studio' })
    const ask = await until(async () => (await studio.api('/machines')).asks.find((a) => a.name === 'Desk'), 20000, 200)
    const no = [await tried(studio.api(`/machines/asks/${ask.id}`, { allow: true })), await tried(tab(`/machines/asks/${ask.id}`, { allow: true }))]
    ok(no.every((r) => r.status === 403 && r.code === 'person' && PERSON.test(r.said)) && !(await devices(studio)).some((d) => d.name === 'Desk'), 'one that asks to link isn\'t allowed by a program, nor in a browser tab: it still waits', no)
    ok((await tried(tab(`/machines/asks/${ask.id}`, { allow: false }))).status === 200, 'control: turned down from the tab')
  })

  await part('linked from here by a program', async () => {
    await studio.api('/machines', { link: (await home.api('/relay/pair', {})).pairing.link })
    const at = await until(async () => (await devices(studio)).find((d) => d.name === 'Home'), 30000, 200)
    const m = await until(async () => { const x = (await studio.api('/machines')).machines.find((y) => y.name === 'Home'); return x?.online && x.held ? x : null }, 10000, 200)
    ok(at?.fresh === true && m?.held === true, 'it\'s linked, and New here: it meets your other computers once you keep it', { at, m: m && { online: m.online, held: m.held } })
    ok((await studio.api('/machines')).newDevices.some((d) => d.id === at.id && d.machine), 'and the app says so, with Keep and Remove')
    await studio.you(keep(at.id), {})
    ok(!!(await until(async () => (await studio.api('/machines')).machines.find((y) => y.name === 'Home' && !y.held), 10000, 200)) && !(await device(studio, at.id)).fresh, 'control: kept, it\'s one of yours')
  })

  await part('a server with no app', async () => {
    const c = await pair(home, 'Tablet')
    const no = await tried(home.api(keep(c.deviceId), {}))
    ok(no.status === 403 && no.code === 'person', 'a program with the key can\'t keep a phone there', no)
    const page = await tried(asPerson(home, { cookieOnly: true })(keep(c.deviceId), {}))
    ok(page.status === 200 && !(await device(home, c.deviceId)).fresh, 'its own signed-in page can: there\'s no app to do it in', page)
  })
} catch (e) { ok(false, `the suite stopped: ${e.stack}`) } finally {
  for (const c of links) try { c.close() } catch { /* closed */ }
  for (const k of kits) k.stop()
  for (const r of relays) r.stop()
  await sleep(100)
}
process.exit(done().fail ? 1 : 0)
