// Who may move What's Using Space's Recommendations to the Trash (POST /api/tools/space/trash),
// from where the browser and the phone suites don't reach: another of your computers, linked, and
// Tailscale. Two kits, "Studio" and "Desk", each on a relay stand-in of its own, linked both ways,
// with no browser; Studio's Trash a stand-in (stand-ins/trash.cjs, into a folder in its own home).
//   Through Desk (/m/<Studio>/api/tools/space/trash): Desk's own app window and a program on Desk
//   with Desk's key, each refused, nothing moved. On Studio: its own window's proof with Tailscale's
//   login header, or a forwarded host of Tailscale's, refused; the window's proof alone moves it.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, startRelay, checks, until, windowFetch, TEST } from '../lib/harness.mjs'

const { ok, done } = checks('tools-space-across')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const ra = await startRelay('tools-space-across-studio')
const rb = await startRelay('tools-space-across-desk')
const studio = await startKit('tools-space-across-studio', {
  window: true,
  env: ({ bin, home, data }) => {
    fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(ra.relayFile))
    return {
      BRIDGE_COMPUTER_NAME: 'Studio', BRIDGE_LINK_PING_MS: '1500', BRIDGE_REMOTE_ICE: 'none',
      BRIDGE_TRASH: path.join(TEST, 'stand-ins', 'trash.cjs'), BRIDGE_TEST_TRASH_DIR: path.join(home, '.Trash'), BRIDGE_TEST_TRASH_LOG: path.join(bin, 'trash.log'),
      BRIDGE_MDLS: path.join(TEST, 'stand-ins', 'mdls.cjs'), BRIDGE_MDFIND: 'none', BRIDGE_DOCKER: 'none', BRIDGE_SPACE_MIN: '0',
      // (Its recommendations as a Mac's on any computer: Xcode's DerivedData is one only there.)
      BRIDGE_SPACE_OS: 'darwin',
    }
  },
})
const desk = await startKit('tools-space-across-desk', { window: true, env: ({ data }) => { fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(rb.relayFile)); return { BRIDGE_COMPUTER_NAME: 'Desk', BRIDGE_LINK_PING_MS: '1500', BRIDGE_REMOTE_ICE: 'none' } } })
const trashed = () => { try { return fs.readFileSync(path.join(studio.bin, 'trash.log'), 'utf8').trim().split('\n').filter(Boolean) } catch { return [] } }
const T = '/api/tools/space/trash'

try {
  await studio.api('/setup', { name: 'Tester' })
  await desk.api('/setup', { name: 'Tester' })
  const online = await until(async () => (await studio.api('/relay')).online && (await desk.api('/relay')).online, 20000)
  await studio.api('/machines', { link: (await desk.api('/relay/pair', {})).pairing.link })
  const other = async (k, name) => (await k.api('/machines')).machines.find((m) => m.name === name) || null
  const linked = await until(async () => (await other(studio, 'Desk'))?.online && (await other(desk, 'Studio'))?.online, 40000, 300)
  // (Each computer kept on the other, as you'd keep it.)
  for (const [k, r] of [[desk, ra], [studio, rb]]) {
    const d = (await k.api('/relay')).devices.find((x) => x.kind === 'computer' && x.relay === r.url)
    if (d?.fresh) await k.api(`/relay/devices/${d.id}/keep`, {})
  }
  ok(!!online && !!linked, 'Studio and Desk linked, each through its own relay')
  const S = await other(desk, 'Studio')

  // Studio's files: a DerivedData project for each try, so any move shows which one did it.
  for (const n of ['A1', 'A2', 'A6', 'A7', 'C1']) { const f = path.join(studio.home, 'Library/Developer/Xcode/DerivedData', n, 'x'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.alloc(20000, 1)) }
  const studioWin = windowFetch(studio.windowSecret)
  const deskWin = windowFetch(desk.windowSecret)
  const r0 = await studioWin(`${studio.url}/api/tools/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tool: 'space-recs', wait: 20000 }) }).then((r) => r.json())
  const look = await until(async () => (await studio.api('/tools/screen/space-recs')).kept?.[0], 20000)
  ok(r0.state === 'done' && !!look, 'a look, from Studio\'s own window')
  const bodyFor = (n) => { const x = look.items.find((i) => i.id === 'xcode'); return { at: look.at, items: [{ id: 'xcode', paths: [x.paths.find((q) => q.p.endsWith(`/DerivedData/${n}`)).p] }] } }
  const post = (f, url, body, headers = {}) => f(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }).then(async (r) => [r.status, (await r.json().catch(() => ({}))).code])
  const there = (n) => fs.existsSync(path.join(studio.home, 'Library/Developer/Xcode/DerivedData', n))

  await part('through another of your computers', async () => {
    const a1 = await post(deskWin, `${desk.url}/m/${S.id}${T}`, bodyFor('A1'))
    const a2 = await post(fetch, `${desk.url}/m/${S.id}${T}`, bodyFor('A2'))
    ok(a1[0] === 403 && a2[0] === 403 && there('A1') && there('A2') && !trashed().length, 'Desk\'s own app window, and a program on Desk with Desk\'s key, through Desk to Studio: each refused, nothing moved', { a1, a2 })
  })

  await part('Tailscale, with the window\'s proof', async () => {
    const a6 = await post(studioWin, `${studio.url}${T}`, bodyFor('A6'), { 'tailscale-user-login': 'someone@example.com' })
    const a7 = await post(studioWin, `${studio.url}${T}`, bodyFor('A7'), { 'x-forwarded-host': 'studio.example.ts.net' }) // private-ok: a made-up Tailscale name, for a request said to come through Tailscale
    ok(a6[0] === 403 && a7[0] === 403 && there('A6') && there('A7') && !trashed().length, 'Studio\'s own window\'s proof with Tailscale\'s login header, or a forwarded host of Tailscale\'s: refused, nothing moved', { a6, a7 })
    const c1 = await post(studioWin, `${studio.url}${T}`, bodyFor('C1'))
    ok(c1[0] === 200 && !there('C1') && trashed().length === 1, 'and the window\'s proof alone (at the computer itself): moved', c1)
  })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
} finally {
  studio.stop()
  desk.stop()
  ra.stop()
  rb.stop()
}
process.exit(done().fail ? 1 : 0)
