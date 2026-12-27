// The settings file, edited whole (Settings › Advanced) or a setting at a time: what's yours alone to
// turn on is looked for the same by either way, and all of it, whatever else the settings hold. A group
// that isn't one ("meetings": "x") is refused, and so are settings that can't be checked: nothing is saved.
//   Before: one that couldn't be read ended the look, and the rest of the file was saved unlooked at.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, asPerson, rawFetch } from '../lib/harness.mjs'

const { ok, done } = checks('settings-kept')
let kit = null
try {
  kit = await startKit('settings-kept', { window: true, config: { meetings: { screenWatch: false }, obsidianSync: { on: true, memory: false } } })
  await kit.api('/setup', { name: 'Tester' })
  const file = () => JSON.parse(fs.readFileSync(path.join(kit.data, 'config.json'), 'utf8'))
  const tried = (p) => p.then(() => ({ status: 200 }), (e) => ({ status: e.status, code: e.code || e.j?.code, said: e.message }))
  const raw = (more, by = kit.api) => tried(by('/settings/raw', { text: JSON.stringify({ ...file(), ...more }) }, 'PUT'))
  const patch = (more, by = kit.api) => tried(by('/settings', more, 'PATCH'))
  // As it was after each: what's refused saves none of it.
  const same = async (fn) => { const was = JSON.stringify(file()); const r = await fn(); return { ...r, same: JSON.stringify(file()) === was } }

  const yours = [['the screen', { computerUse: { here: true } }], ['Finder\'s Quick Actions', { mac: { quickActions: true } }], ['Computer Use\'s model', { computerUse: { model: 'claude:sonnet' } }], ['About You shared', { memory: { shareAboutYou: true } }]]
  for (const [what, more] of yours) {
    const alone = await same(() => raw(more))
    const beside = []
    for (const bad of [{ meetings: 'x' }, { meetings: 5 }, { trials: 'x' }, { desktop: ['x'] }, { meetings: { captureRules: { x: 1 } } }]) beside.push(await same(() => raw({ ...more, ...bad })))
    const patched = await same(() => patch({ ...more, meetings: 'x' }))
    ok(alone.status === 403 && alone.same && [...beside, patched].every((r) => [400, 403].includes(r.status) && r.same), `${what}: not turned on by a program with the whole file, nor beside a group that isn't one`, { alone, beside, patched })
  }
  const named = await same(() => raw({ meetings: 'x' }))
  ok(named.status === 400 && named.said === '"meetings" in the settings holds a group ({ ... }), so nothing was saved.' && named.same, 'a group that isn\'t one is refused, saying which', named)
  const byYou = await same(() => raw({ meetings: 'x' }, asPerson(kit)))
  ok(byYou.status === 400 && byYou.same, 'in the app\'s own window too: a slip there isn\'t saved', byYou)

  // Left out rather than set: what the next start would make of it counts.
  const { screenWatch, ...meetings } = file().meetings
  const unsaid = [await same(() => raw({ meetings: { ...meetings, callVideo: true } })), await same(() => patch({ meetings: { screenWatch: null, callVideo: true } }))]
  ok(screenWatch === false && unsaid.every((r) => r.status === 403 && r.code === 'person' && r.same), 'watching the call\'s window isn\'t turned on by leaving its switch out for the next start to settle', unsaid)
  const far = (body, m, u) => rawFetch(`${kit.url}/api${u}`, { method: m, headers: { 'content-type': 'application/json', authorization: `Bearer ${kit.key}`, 'x-bridge-relay': 'phone-test' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, code: (await r.json().catch(() => ({}))).code }))
  const vault = [await same(() => far({ obsidianSync: { memory: null } }, 'PATCH', '/settings')), await same(() => far({ text: JSON.stringify({ ...file(), obsidianSync: { on: true } }) }, 'PUT', '/settings/raw'))]
  ok(vault.every((r) => r.status === 403 && r.code === 'here' && r.same), 'nor Memory in Your Vault turned back on from elsewhere by leaving it out', vault)

  const plain = [await raw({ units: 'metric', mail: null }), await patch({ meetings: { callVideo: true } })]
  ok(plain.every((r) => r.status === 200) && file().units === 'metric' && file().meetings.callVideo === true && file().meetings.screenWatch === false, 'control: the rest saves, whole or a setting at a time', plain)
  const mine = await raw({ mac: { quickActions: true } }, asPerson(kit))
  ok(mine.status === 200 && file().mac?.quickActions === true, 'control: the app\'s own window turns on what\'s yours to', mine)
} catch (e) { ok(false, `the suite stopped: ${e.stack}`) } finally { kit?.stop() }
process.exit(done().fail ? 1 : 0)
