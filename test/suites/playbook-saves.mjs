// The Chief of Staff's playbook guard at the moment it puts the file back (agentmemory.js swap), in this
// process, with a save slipped in where it hurts:
//   a save just before the file is moved, one just after, and one from an editor that had it open: each
//     is in To Keep or in the file, never in neither;
//   one left moved aside as Bridge AI stopped is back at the next start, and what was only in it asked about;
//   a file seen empty for a moment, as it is while it's saved, isn't a change;
//   an earlier change is let go for a later one only when that has all of it: what it took out too, whole
//     lines, and as many of them;
//   an earlier save of a line you were still typing is on the later one's card, asked about once: kept
//     with it, and when it's dropped a whole line of yours is a card of its own again;
//   an edit put back while the Chief works is said once.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const dir = path.join(HERE, '..', '.out', 'kits', `playbook-saves-${process.pid}`)
fs.mkdirSync(path.join(dir, 'data'), { recursive: true })
process.env.BRIDGE_HOME = path.join(dir, 'data')
process.env.HOME = dir
const { checks, sleep, until } = await import('../lib/harness.mjs')
const { ok, done } = checks('playbook-saves')
const origin = await import('../../server/runtime/origin.js')
const projMemory = await import('../../server/projmemory.js')
const guard = await import('../../server/agentmemory.js')
const { DATA } = await import('../../server/paths.js')
if (!path.resolve(DATA).startsWith(path.resolve(dir))) { console.log('not its own data folder'); process.exit(1) }

const chief = path.join(dir, 'data', 'chief')
const state = path.join(chief, 'state')
const pb = path.join(state, 'playbook.md')
fs.mkdirSync(state, { recursive: true })
const P0 = '# Playbook\n\n- One\n- Two\n- Two\n'
fs.writeFileSync(pb, P0)
fs.writeFileSync(path.join(state, 'ledger.md'), '# Ledger\n')
const told = []
const you = { you: true }
projMemory.configure({ name: 'Tester' }, { person: () => 'window', computer: () => true, noApp: () => false })
guard.configure({
  cfg: {}, chiefDir: chief, you: () => 'Tester', fleet: async () => ({ agents: [] }), agentOf: async () => null, computer: () => true,
  person: (r) => r === you, noApp: () => false, appKnown: async () => {}, thisName: () => 'Desk', template: () => [], changed: () => {}, waits: (f) => told.push(f),
  skillHomes: () => [], vault: () => null, shareAbout: () => false, persona: () => '', agentFiles: () => {},
})
const read = () => { try { return fs.readFileSync(pb, 'utf8') } catch { return null } }
const items = () => projMemory.review().scopes.find((x) => x.scope === 'c.playbook')?.groups.flatMap((g) => g.items) || []
const of = (x, op) => (x?.diff || []).filter((d) => d.op === op).map((d) => d.text)
const says = (l) => items().find((x) => of(x, '+').includes(l))
const drop = (x) => projMemory.drop('c.playbook', x.id, { from: 'computer' })
const keep = (x) => projMemory.keep('c.playbook', x.id, { from: 'computer' })
const clear = () => { for (let i = 0; i < 9 && items().length; i++) for (const x of items()) { try { drop(x) } catch { /* went with another */ } } }
// A line about to go in to the Chief: what isn't kept is put back now.
const PANE = 'w1:p1'
const putBack = () => origin.before(PANE, 'bridge', { chief: true, paneId: PANE })
const goes = () => { origin.submitted(PANE, 'bridge', { chief: true, paneId: PANE, cwd: chief, status: 'working' }) }
const over = async () => { guard.observe({ agents: [{ chief: true, paneId: PANE, cwd: chief, status: 'working' }] }); guard.observe({ agents: [{ chief: true, paneId: PANE, cwd: chief, status: 'idle' }] }); await sleep(4200); guard.observe({ agents: [{ chief: true, paneId: PANE, cwd: chief, status: 'idle' }] }) }
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const real = { renameSync: fs.renameSync, linkSync: fs.linkSync }
const mine = (f) => path.resolve(String(f)).startsWith(path.resolve(fs.realpathSync(state)) + path.sep)

try {
  await part('as it was', async () => {
    guard.look()
    ok(read() === P0 && !items().length, 'the first start: as it was, and nothing asked', items())
  })

  await part('a save just before it is moved', async () => {
    fs.writeFileSync(pb, `${P0}- By something\n`)
    let once = false
    // (Saved as the guard's own move of the file begins: after it last looked.)
    fs.renameSync = (a, b) => { if (!once && (mine(a) || mine(b)) && /playbook\.md/.test(`${a}${b}`)) { once = true; fs.writeFileSync(pb, `${P0}- Yours, that moment\n`) } return real.renameSync(a, b) }
    try { putBack() } finally { fs.renameSync = real.renameSync }
    await sleep(50)
    ok(once && read() === P0 && !!says('- By something') && !!says('- Yours, that moment'), 'a save in the moment before the file is put back: it waits for you too', { once, file: read(), waits: items().map((x) => of(x, '+')) })
    goes(); await over(); clear()
  })

  await part('a save just after it is moved', async () => {
    fs.writeFileSync(pb, `${P0}- By something else\n`)
    let once = false
    fs.linkSync = (a, b) => { if (!once && mine(b) && path.basename(b) === 'playbook.md') { once = true; fs.writeFileSync(pb, `${P0}- Yours, as it went\n`) } return real.linkSync(a, b) }
    try { putBack() } finally { fs.linkSync = real.linkSync }
    await sleep(50)
    ok(once && !!says('- By something else') && (read().includes('- Yours, as it went') || !!says('- Yours, as it went')), 'a save as the kept one goes in its place: not written over', { once, file: read(), waits: items().map((x) => of(x, '+')) })
    goes(); await over(); clear()
  })

  await part('an editor that has it open', async () => {
    fs.writeFileSync(pb, `${P0}- By a third\n`)
    const fd = fs.openSync(pb, 'a')
    putBack()
    fs.writeSync(fd, '- Yours, to the file it had open\n')
    fs.closeSync(fd)
    ok(read() === P0 && !!(await until(() => says('- Yours, to the file it had open'), 4000, 100)), 'saved to the file it had open, after it was moved: it waits for you', { file: read(), waits: items().map((x) => of(x, '+')) })
    goes(); await over(); clear()
    ok(read() === P0, 'dropped: as it was', read())
    fs.writeFileSync(pb, `${P0}- By a fourth\n`)
    putBack()
    const w = fs.openSync(pb, 'w') // (emptied first, then written, as most editors and programs save)
    putBack()
    fs.writeSync(w, `${P0}- Yours, saved over it\n`)
    fs.closeSync(w)
    ok(!!(await until(() => read().includes('- Yours, saved over it') || says('- Yours, saved over it'), 4000, 100)) && !!says('- By a fourth'), 'saved in two steps, the file put back between them: it waits too, and what waited before it', { file: read(), waits: items().map((x) => of(x, '+')) })
    goes(); await over(); clear()
  })

  await part('nothing left behind', async () => {
    await sleep(10500)
    ok(!fs.readdirSync(state).some((f) => /\.(aside|tmp)$/.test(f)), 'the file moved aside is put away once nobody saves to it', fs.readdirSync(state))
  })

  await part('empty for a moment', async () => {
    fs.writeFileSync(pb, '')
    guard.look({ all: true })
    const at = items().length
    fs.writeFileSync(pb, `${P0}- Saved in two steps\n`)
    ok(at === 0 && items().length === 1 && !!says('- Saved in two steps'), 'a file seen empty while it\'s being saved isn\'t a change of its own', { at, waits: items().map((x) => [of(x, '+'), of(x, '-').length]) })
    clear()
  })

  await part('what a later one has', async () => {
    fs.writeFileSync(pb, P0.replace('- One\n', ''))
    const out = items().find((x) => of(x, '-').includes('- One'))
    fs.writeFileSync(pb, `${P0}- A later line\n`)
    const list = items()
    ok(!!out && list.some((x) => x.id === out.id) && !!says('- A later line'), 'a line you took out, put back by a later save: your change still waits', list.map((x) => [of(x, '+'), of(x, '-')]))
    clear()
    fs.writeFileSync(pb, P0.replace('- Two\n', ''))
    const one = items()[0]
    fs.writeFileSync(pb, `${P0.replace('- Two\n', '')}- And another\n`)
    ok(!!one && items().length === 1 && of(items()[0], '-').join() === '- Two' && !!says('- And another'), 'one of two lines alike taken out, then more added: one change, with both', items().map((x) => [of(x, '+'), of(x, '-')]))
    clear()
    fs.writeFileSync(pb, `${P0}- Never push\n`)
    items()
    fs.writeFileSync(pb, `${P0}- Never push on Sundays, any other day is fine\n`)
    const x = says('- Never push on Sundays, any other day is fine')
    ok(!!x && items().length === 1 && x.earlier?.join() === '- Never push', 'a line written on: one card, with how it was before on it', items().map((y) => [of(y, '+'), y.earlier]))
    keep(x)
    ok(read().endsWith('any other day is fine\n') && !items().length, 'kept: nothing left to ask', { file: read(), waits: items() })
    fs.writeFileSync(pb, P0); clear(); for (const y of items()) keep(y)
  })

  await part('with somebody else\'s after yours', async () => {
    const was = read()
    fs.writeFileSync(pb, `${was}- A rule of yours\n`)
    putBack()
    fs.writeFileSync(pb, `${was}- A rule of yours\n- And one that isn't\n`)
    const list = items()
    const x = says('- And one that isn\'t')
    ok(list.length === 1 && !!x, 'an edit put back, then saved again with more: asked once', list.map((y) => of(y, '+')))
    drop(x)
    ok(items().length === 1 && !!says('- A rule of yours'), 'that dropped: your own line is still there to keep', items().map((y) => of(y, '+')))
    keep(says('- A rule of yours'))
    ok(read() === `${was}- A rule of yours\n` && !items().length, 'and kept', { file: read(), waits: items() })
    goes(); await over()
  })

  await part('said once', async () => {
    const was = read()
    told.length = 0
    goes()
    guard.observe({ agents: [{ chief: true, paneId: PANE, cwd: chief, status: 'working' }] })
    fs.writeFileSync(pb, `${was}- While it works\n`)
    const look = () => guard.observe({ agents: [{ chief: true, paneId: PANE, cwd: chief, status: 'working' }] })
    look()
    ok(read() === was && !told.length, 'put back while it works, and not said yet: it may be the Chief\'s own', told)
    await until(() => { look(); return told.length }, 6000, 300)
    fs.writeFileSync(pb, `${was}- While it works\n- And more\n`)
    look(); await sleep(3300); look(); look()
    ok(told.join() === 'playbook' && items().length === 1, 'then said once, another save of it not again', { told, waits: items().map((y) => of(y, '+')) })
    await over(); clear()
  })

  await part('stopped as it went', async () => {
    const was = read()
    fs.renameSync(pb, path.join(state, '.playbook.md.1-1-0000000000000000.aside'))
    fs.writeFileSync(path.join(state, '.ledger.md.1-2-0000000000000000.aside'), '# Ledger\n- Only in the one moved aside\n')
    const again = await import('node:child_process')
    const r = again.spawnSync(process.execPath, ['--input-type=module', '-e', `
      const g = await import(${JSON.stringify(path.join(HERE, '..', '..', 'server', 'agentmemory.js'))})
      g.configure({ cfg: {}, chiefDir: ${JSON.stringify(chief)}, you: () => 'Tester', fleet: async () => ({ agents: [] }), person: () => false, noApp: () => false, thisName: () => 'Desk', template: () => [], changed: () => {} })
      console.log(JSON.stringify(g.waiting())); process.exit(0)`], { env: process.env, encoding: 'utf8' })
    ok(read() === was && r.stdout.trim().endsWith('["ledger"]') && !fs.readdirSync(state).some((f) => /\.aside$/.test(f)), 'stopped with one moved aside: the file is back at the next start, and what was only in it waits', { out: r.stdout.slice(-200), err: r.stderr.slice(-300), files: fs.readdirSync(state) })
  })
} catch (e) { ok(false, `crashed: ${e.stack}`) } finally { Object.assign(fs, real); fs.rmSync(dir, { recursive: true, force: true }) }
process.exit(done().fail ? 1 : 0)
