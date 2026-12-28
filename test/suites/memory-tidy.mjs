// The nightly memory tidy (server/memtidy.js, BR-302), with no browser.
//
// One project's kept notes, as they'd be after a few weeks: the same decision kept twice (a
// meeting's and an agent's), one of yours said again by an agent, an open item past its date (and
// one of yours past its date), two decisions that say opposite things (January and March for the
// beta), and a proposal waiting 70 days.
//
// In this process, with no model: on battery at 04:00 it waits (and says so) until 10:00, then runs:
// the duplicates and the one past its date proposed, contradictions not checked and said why, the
// old proposal let go and said; nothing changes before Keep; a note of yours is never the one
// changed (the agent's copy of yours is proposed replaced by yours).
//
// Then a server at 03:10 (BRIDGE_TEST_CLOCK) with the stand-in model: the first look after 03:00
// runs it by itself; one card in To Keep, "Nightly tidy", with two duplicates, one past its date and
// the planted contradiction (the older marked replaced by the newer), each with its before; the last
// run's time and result at GET /api/memory/tidy; Keep all from the page changes the notes and
// MEMORY.md; Tidy now runs it again from the page (and not with Bridge AI's key), finding nothing new.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, startModel, checks, until, OUT, TEST, rawFetch, testClock, asPerson } from '../lib/harness.mjs'

const { ok, done } = checks('memory-tidy')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const DAY = 864e5
const PID = 'prj_atlasaaa'
const ago = (d) => new Date(Date.now() - d * DAY).toISOString()
// The notes, as files (the store's own format: projmemory.js).
function seed(data) {
  const dir = path.join(data, 'projects', PID)
  for (const d of ['memory', 'proposed']) fs.mkdirSync(path.join(dir, d), { recursive: true })
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ id: PID, name: 'Atlas', also: [], path: null, term: null, createdAt: ago(40) }))
  const note = (where, id, o) => fs.writeFileSync(path.join(dir, where, `${o.type}-${id}.md`), `---\nid: ${id}\n${Object.entries(o).filter(([k]) => k !== 'body').map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n${o.body}\n`)
  note('memory', 'n_aaaaaaaaaa', { type: 'decision', title: 'Ship the export in January', by: 'meeting', by_name: 'Weekly sync', source: 'you', created: ago(30), body: 'Dana ships the export in January.' })
  note('memory', 'n_bbbbbbbbbb', { type: 'decision', title: 'Ship the export in January', by: 'agent', by_name: 'Claude Code', source: 'you', created: ago(10), body: 'Dana ships the export in January.' })
  note('memory', 'n_cccccccccc', { type: 'fact', title: 'Vendors are paid net 30', by: 'you', source: 'you', created: ago(25), body: 'Every vendor invoice is paid net 30.' })
  note('memory', 'n_dddddddddd', { type: 'fact', title: 'Vendors are paid net 30 days', by: 'agent', by_name: 'Codex', source: 'you', created: ago(5), body: 'Every vendor invoice is paid net 30 days.' })
  note('memory', 'n_eeeeeeeeee', { type: 'open', title: 'Send the deck to finance', by: 'meeting', by_name: 'Weekly sync', source: 'you', created: ago(28), valid_until: new Date(Date.now() - 3 * DAY).toISOString().slice(0, 10), body: 'Priya sends it.' })
  note('memory', 'n_ffffffffff', { type: 'open', title: 'Renew the domain', by: 'you', source: 'you', created: ago(28), valid_until: new Date(Date.now() - 3 * DAY).toISOString().slice(0, 10), body: 'Before it lapses.' })
  note('memory', 'n_gggggggggg', { type: 'decision', title: 'Launch the beta in January', by: 'meeting', by_name: 'Planning', source: 'you', created: ago(20), body: 'The beta launches to everyone in January.' })
  note('memory', 'n_hhhhhhhhhh', { type: 'decision', title: 'Launch the beta in March', by: 'chief', source: 'you', created: ago(2), body: 'The beta launches to everyone in March, after the audit.' })
  note('proposed', 'n_iiiiiiiiii', { type: 'fact', title: 'An old proposal', by: 'agent', source: 'you', created: ago(70), fingerprint: 'x', body: 'Nobody looked at it.' })
}

// ---------- In this process, with no model ----------
{
  const base = path.join(OUT, 'kits', `memory-tidy-unit-${process.pid}`)
  fs.rmSync(base, { recursive: true, force: true })
  fs.mkdirSync(path.join(base, 'home'), { recursive: true })
  process.env.BRIDGE_HOME = path.join(base, 'data')
  process.env.HOME = path.join(base, 'home')
  process.env.BRIDGE_TELEMETRY = '0'
  seed(process.env.BRIDGE_HOME)
  const tidy = await import('../../server/memtidy.js')
  const pm = await import('../../server/projmemory.js')
  const power = await import('../../server/power.js')
  const s = `p.${PID}`
  const before = JSON.stringify(pm.notes(s).map((n) => [n.id, n.replaced_by || null, n.retired || null]))
  await part('on battery, then with no model', async () => {
    power.set(true)
    const at = (h, m) => { const d = new Date(); d.setHours(h, m, 0, 0); return d }
    ok(await tidy.check(at(2, 50)) === null && !tidy.last(), 'before 03:00: nothing')
    ok(await tidy.check(at(4, 0)) === null && /waits for power until 10:00/.test(tidy.last()?.waitingWhy || ''), 'on battery at 04:00: it waits, and says so', tidy.last())
    const r = await tidy.check(at(10, 5))
    ok(r && r.duplicates === 2 && r.past === 1 && r.contradictions === 0 && r.letGo === 1, 'at 10:00 it runs anyway: two duplicates, one past its date, the old proposal let go', r)
    ok(r.why === 'No model for meeting notes: contradictions weren\'t checked' && /^Nightly tidy: 2 duplicates, 1 past its date$/.test(r.result) && /1 proposal waiting more than 60 days was let go/.test(r.letGoSaid || ''), 'with no model: the rest tidied, and it says contradictions weren\'t checked', r)
    ok(await tidy.check(at(11, 0)) === null, 'once a day')
    power.set(false)
  })
  await part('proposed, nothing changed', async () => {
    const waiting = pm.notes(s, { state: 'proposed' })
    ok(waiting.length === 3 && waiting.every((x) => x.by === 'tidy' && x.act) && !waiting.some((x) => x.id === 'n_iiiiiiiiii'), 'three proposals from the tidy, the old one gone', waiting.map((x) => [x.title, x.act]))
    ok(JSON.stringify(pm.notes(s).map((n) => [n.id, n.replaced_by || null, n.retired || null])) === before, 'nothing changes before Keep')
    const yours = new Set(pm.notes(s).filter((n) => n.by === 'you').map((n) => n.id))
    ok(!waiting.some((x) => yours.has(x.target)), 'a note of yours is never the one changed', waiting.map((x) => x.target))
    const net = waiting.find((x) => x.target === 'n_dddddddddd')
    ok(net?.act === 'replace' && net.replaces === 'n_cccccccccc', 'the agent\'s copy of yours: proposed replaced by yours', net)
    ok(waiting.find((x) => x.act === 'replace' && x.target === 'n_aaaaaaaaaa')?.replaces === 'n_bbbbbbbbbb', 'the older of two the same: proposed replaced by the newer')
    ok(!waiting.some((x) => x.target === 'n_ffffffffff') && waiting.some((x) => x.act === 'retire' && x.target === 'n_eeeeeeeeee'), 'past its date: the meeting\'s proposed retired, yours left alone')
  })
}

// ---------- A server at 03:10, with the stand-in model ----------
const model = await startModel('memory-tidy')
const clock = testClock('03:10')
const kit = await startKit('memory-tidy', { window: true, env: ({ data }) => { seed(data); return { ...clock.env, BRIDGE_MEMTIDY_FIRST_MS: '4000', BRIDGE_MEMTIDY_EVERY_MS: '2000' } } })
const asPage = asPerson(kit, { testHeader: true })
try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')
  await kit.api('/settings', { meetings: { model: 'openai:gpt-5' } }, 'PATCH')
  await part('the night\'s run, by itself', async () => {
    const last = await until(async () => { const t = await kit.api('/memory/tidy'); return t.last?.by === 'night' && t.last.result !== 'Nothing to tidy' ? t.last : null }, 40000, 500)
    ok(last && last.duplicates === 2 && last.past === 1 && last.contradictions === 1 && last.letGo === 1 && !last.why && last.result === 'Nightly tidy: 2 duplicates, 1 past its date, 1 contradiction', 'after 03:00, by itself: the duplicates, the one past its date and the contradiction, with the model', last)
    ok(model.asked(/^Do these two notes from one project's memory say opposite things/).length >= 1 && model.asked(/^Do these two notes/).every((x) => /----- first note \[\w+\] -----/.test(JSON.stringify(x))), 'the model asked, the notes given as marked data')
    const r = await kit.api('/memory/review')
    const sc = r.scopes.find((x) => x.scope === `p.${PID}`)
    const card = sc?.groups.find((g) => g.source.startsWith('tidy:'))
    ok(sc?.groups.length === 1 && card?.count === 4 && /^Nightly tidy, /.test(card.label), 'one card in To Keep: Nightly tidy, four changes', sc?.groups)
    const c = card.items.find((x) => /^Contradicts a newer one/.test(x.title))
    ok(c?.target === 'n_gggggggggg' && c.replaces === 'n_hhhhhhhhhh' && c.before?.title === 'Launch the beta in January' && c.with?.title === 'Launch the beta in March', 'the contradiction: the older marked replaced by the newer, with the before', c)
    ok(card.items.every((x) => x.before), 'each with its before')
    ok((await kit.api(`/memory/projects/${PID}`)).notes.decision.every((n) => !n.replaced_by), 'nothing changed before Keep')
    const keep = await asPage('/memory/review/keep-group', { scope: `p.${PID}`, source: card.source, ids: card.items.map((x) => x.id) })
    const v = await kit.api(`/memory/projects/${PID}`)
    const idx = v.index
    ok(keep.kept === 4 && v.notes.decision.find((n) => n.id === 'n_gggggggggg')?.replaced_by === 'n_hhhhhhhhhh' && v.notes.open.find((n) => n.id === 'n_eeeeeeeeee')?.retired && !/Launch the beta in January|Send the deck to finance/.test(idx) && /Launch the beta in March/.test(idx), 'Keep all: the notes changed, MEMORY.md without the replaced and the retired', { keep, idx })
  })
  // A pair the model said doesn't contradict isn't asked about again until one of its notes changes.
  await part('asked once', async () => {
    const dir = path.join(kit.data, 'projects', PID, 'memory')
    const put = (id, title, body) => fs.writeFileSync(path.join(dir, `decision-${id}.md`), `---\nid: ${id}\ntype: decision\ntitle: ${title}\nby: agent\nsource: you\ncreated: ${ago(3)}\n---\n${body}\n`)
    put('n_kkkkkkkkkk', 'Weekly invoices use the billing template', 'Invoices for weekly clients use the billing template.')
    put('n_llllllllll', 'Invoices keep the billing template logo', 'The billing template logo stays on invoices.')
    const pairs = () => model.asked(/^Do these two notes/).filter((x) => /billing template logo/.test(JSON.stringify(x)) && /Weekly invoices/.test(JSON.stringify(x))).length
    const tidy = () => asPage('/memory/tidy/run', { scope: `p.${PID}` })
    const n = pairs()
    await tidy()
    const once = pairs() - n
    await tidy()
    ok(once === 1 && pairs() - n === 1, 'two notes that agree: asked about once, and not at the next tidy', [once, pairs() - n])
    const f = path.join(kit.data, 'memory-tidy-asked.json')
    ok(!/invoice|billing|n_k/i.test(fs.readFileSync(f, 'utf8')) && (process.platform === 'win32' || (fs.statSync(f).mode & 0o777) === 0o600), 'what is kept of it: hashes, readable by you only')
    put('n_llllllllll', 'Invoices keep the billing template logo', 'The billing template logo stays on invoices, at the top.')
    await tidy()
    ok(pairs() - n === 2, 'one of them changed: asked again', pairs() - n)
    for (const id of ['n_kkkkkkkkkk', 'n_llllllllll']) fs.rmSync(path.join(dir, `decision-${id}.md`))
  })
  await part('Tidy now', async () => {
    let refused = null
    try { await kit.api('/memory/tidy/run', { scope: `p.${PID}` }) } catch (e) { refused = e.status }
    ok(refused === 403, 'not with Bridge AI\'s key', refused)
    const r = await asPage('/memory/tidy/run', { scope: `p.${PID}` })
    ok(r.last?.by === 'you' && r.last.result === 'Nothing to tidy' && (await kit.api('/memory/tidy')).last.by === 'you', 'from the page: run now, nothing new found, and the last run says so', r.last)
  })
} finally {
  kit.stop()
  model.stop?.()
}

// ---------- Its contradictions, on the account of the project's space ----------
const kit2 = await startKit('memory-tidy-space', { window: true, env: ({ data, home }) => {
  seed(data)
  const dir = path.join(home, 'code', 'atlas')
  fs.mkdirSync(dir, { recursive: true })
  const f = path.join(data, 'projects', PID, 'project.json')
  fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), path: dir }))
  // (Its usual login signed in, as the stand-in takes it.)
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true })
  fs.writeFileSync(path.join(home, '.claude', '.credentials.json'), '{"stand-in":true}')
  return { BRIDGE_MEMTIDY_FIRST_MS: '3600000' }
} })
kit2.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
try {
  await part('a project in a space with its own account', async () => {
    const run = () => asPerson(kit2, { testHeader: true })('/memory/tidy/run', { scope: `p.${PID}` })
    const ran = () => { try { return fs.readFileSync(path.join(kit2.home, 'claude-print.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((x) => /^You compare two notes|^Do these two/.test(x.began)) } catch { return [] } }
    await kit2.api('/setup', { name: 'Tester' })
    await kit2.api('/agents/catalog')
    await kit2.api('/settings', { meetings: { model: 'cli:claude' } }, 'PATCH')
    const work = await kit2.api('/accounts', { kind: 'claude', label: 'Work' })
    const dir = path.join(kit2.home, 'code', 'atlas')
    const spaceOf = async (l) => (await kit2.api('/fleet')).workspaces.find((w) => w.label === l)
    await kit2.api('/agents/launch', { kind: 'shell', cwd: dir, label: 'T', newSpace: 'Office' })
    await until(async () => (await spaceOf('Office')) && (await kit2.api('/fleet')).panes?.length, 10000)
    await kit2.api(`/workspaces/${encodeURIComponent((await spaceOf('Office')).id)}/account`, { kind: 'claude', account: work.id })
    await run()
    ok(ran().length > 0 && ran().every((x) => x.dir?.endsWith(work.id)), 'its notes are compared on its space\'s account', ran())
    const n = ran().length
    await kit2.api('/agents/launch', { kind: 'shell', cwd: dir, label: 'T2', newSpace: 'House' })
    await until(async () => (await spaceOf('House')) && (await kit2.api('/fleet')).panes?.length > 1, 10000)
    const r = await run()
    ok(ran().length === n && /^Contradictions weren't checked: .*different Claude Code accounts \(Work and your default\)/.test(r.last?.why || ''), 'open in two spaces that don\'t agree: not asked at all, and why', { ran: ran().length - n, why: r.last?.why })
    // Not open that night: where it was last open, if that's known.
    const close = async (l) => { await kit2.api(`/workspaces/${encodeURIComponent((await spaceOf(l)).id)}/close`, {}); await until(async () => !(await spaceOf(l)), 10000) }
    await close('House')
    await close('Office')
    const n2 = ran().length
    await run()
    ok(ran().length > n2 && ran().slice(n2).every((x) => x.dir?.endsWith(work.id)), 'not open that night: on the account of the space it was last open in', ran().slice(n2))
    // Never open in a space here.
    const other = path.join(kit2.home, 'code', 'elsewhere')
    fs.mkdirSync(other, { recursive: true })
    const f = path.join(kit2.data, 'projects', PID, 'project.json')
    fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), path: other }))
    const n3 = ran().length
    const r3 = await run()
    ok(ran().length === n3 && /^Contradictions weren't checked: elsewhere isn't open in a space/.test(r3.last?.why || ''), 'which one isn\'t known: not asked, and why', { ran: ran().length - n3, why: r3.last?.why })
    await kit2.api('/agents/launch', { kind: 'shell', cwd: dir, label: 'T3', newSpace: 'Office' })
    await until(() => spaceOf('Office'), 10000)
    await kit2.api(`/workspaces/${encodeURIComponent((await spaceOf('Office')).id)}/account`, { kind: 'claude', account: null })
    await run()
    ok(ran().length > n3 && ran().slice(n3).every((x) => x.dir === null), 'with no account chosen for any space, checked as ever', ran().slice(n3))
  })
} finally { kit2.stop() }
process.exit(done().fail ? 1 : 0)
