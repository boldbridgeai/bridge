// The first start after an update, with the Chief of Staff's folder as an older Bridge AI left it: what's
// in its playbook and ledger then is taken as yours, quietly, and the guard is on from there. The folders
// in fixtures/chief-329 and fixtures/chief-330b9 were made by running those versions' own code
// (3.29.3, and 3.30.0-beta.9, which had a folder for what waits and no copy of the files).
//   What waited in the older one still waits, and can be kept or dropped.
//   A copy that was there and is gone is another thing: that's asked about (chief-playbook-yours).
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, sleep, asPerson, TEST } from '../lib/harness.mjs'

const { ok, done } = checks('playbook-update')
const FROM = [['3.29.3', 'chief-329'], ['3.30.0-beta.9', 'chief-330b9']]
for (const [version, name] of FROM) {
  const from = path.join(TEST, 'fixtures', name)
  let had = null
  const kit = await startKit(`playbook-update-${name}`, {
    window: true,
    env: ({ data }) => {
      fs.cpSync(path.join(from, 'chief'), path.join(data, 'chief'), { recursive: true })
      if (fs.existsSync(path.join(from, 'agents'))) fs.cpSync(path.join(from, 'agents'), path.join(data, 'agents'), { recursive: true })
      had = fs.readFileSync(path.join(data, 'chief', 'state', 'playbook.md'), 'utf8')
      return { BRIDGE_PLAYBOOK_SETTLE_MS: '3000', BRIDGE_TEST_APP: '1' }
    },
  })
  const you = asPerson(kit)
  kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'helper-claude.cjs'), 'utf8'))
  const pb = path.join(kit.data, 'chief', 'state', 'playbook.md')
  const read = () => fs.readFileSync(pb, 'utf8')
  const items = async () => (await kit.api('/memory/review')).scopes.find((x) => x.scope === 'c.playbook')?.groups.flatMap((g) => g.items) || []
  const says = async (l) => (await items()).find((x) => (x.diff || []).some((d) => d.op === '+' && d.text === `- ${l}`))
  try {
    await kit.api('/setup', { name: 'Tester' }); await kit.api('/setup', { name: 'Tester' }); await kit.api('/agents/catalog')
    const before = (() => { try { return fs.readdirSync(path.join(from, 'agents', 'chief', 'proposed')).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(from, 'agents', 'chief', 'proposed', f), 'utf8'))) } catch { return [] } })()
    ok(/Docs changes go to Site/.test(had), `${version}: setup: a line of yours in its playbook`, had.slice(-200))
    await sleep(1500)
    let list = await items()
    ok(!list.some((x) => /deleted or damaged/.test(x.why)) && list.length === before.length && read() === had, `${version}: the first start: nothing said to be deleted or damaged, only what waited already waits, and the file is as it was`, { list: list.map((x) => [x.title, x.why]), before: before.length })
    fs.appendFileSync(pb, '- Written by something else\n')
    const x = await until(() => says('Written by something else'), 12000)
    ok(!!x && !/deleted or damaged/.test(x.why), `${version}: from then on a change nobody can place waits`, (await items()).map((y) => y.why))
    const d = await you(`/memory/review/c.playbook/${x?.id}/drop`, {}).then(() => ({ status: 200 }), (e) => ({ status: e.status, said: e.message }))
    ok(d.status === 200 && read() === had, `${version}: and Drop puts the file back as you had it`, { d, tail: read().slice(-120) })
    for (const y of await items()) {
      const r = await you(`/memory/review/c.playbook/${y.id}/drop`, {}).then(() => 200, (e) => e.status)
      ok(r === 200, `${version}: what waited before can still be answered`, r)
    }
    await kit.restart(() => {})
    ok(!(await items()).length && read() === had, `${version}: started again: nothing to ask`, await items())
  } catch (e) { ok(false, `${version}: crashed: ${e.stack}`) } finally { await kit.stop() }
}
process.exit(done().fail ? 1 : 0)
