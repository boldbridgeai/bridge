// The Chief of Staff's playbook and ledger, and you (the guard in agentmemory.js; chief-playbook has
// who else writes there), with a stand-in Claude Code running it (stand-ins/helper-claude.cjs):
//   in this process: an agent's commands made again on the file as it was (madeagain.js), and nothing
//     said of one that can't be followed;
//   what you send in Bridge AI is yours wherever it's from (the Tasks panel, your reply to a task, an
//     idea, Studio), and so is a sed your turn ran; the same from a program is its own,
//     and what a program changed in a line of yours that waits is no longer yours;
//   what's waiting is out of the file before the Chief works on a task a program sends, and what a turn
//     no person sent writes is put back while it's still at work;
//   nothing you wrote is lost: a whole file written over what you had waiting leaves both, a hundred and
//     more waiting all stay, the rest said;
//   Keep keeps what you were shown, whatever its file in the data folder says since; the copy of your
//     playbook deleted or damaged while Bridge AI was closed is said, never taken as nothing to ask;
//   what can't be seen in a line is written out;
//   what you do to it in Files and Studio in the app's window is yours (saved, saved as a file, an
//     earlier version, renamed, put in the Trash); in a browser tab beside the app it waits, and that's
//     said, with Open in Bridge AI;
//   on a server with no app, its own page is you: your saves stay, nothing is put back, Keep and Drop
//     work there, and a program's don't.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, sleep, browser, page, shot, asPerson, windowHeader, rawFetch, TEST } from '../lib/harness.mjs'
import { madeAgain } from '../../server/madeagain.js'
import { isPlace, openJs, placeOf } from '../../shared/appplaces.js'

const { ok, done } = checks('chief-playbook-yours')

{
  const was = '# P\n- one\n- two\n'
  const ran = (command) => madeAgain(was, [{ name: 'Bash', input: { command }, text: JSON.stringify({ command }) }], 'playbook.md')
  ok(ran("echo '- three' >> state/playbook.md") === `${was}- three\n` && ran("sed -i '' 's/- two/- 2/' state/playbook.md") === '# P\n- one\n- 2\n' && ran("sed -i '/two/d' state/playbook.md") === '# P\n- one\n' && ran("cat >> state/playbook.md <<'E'\n- a\n- b\nE") === `${was}- a\n- b\n`, 'a command made again on the file as it was: echo, sed, a here-document')
  ok(ran('python3 -c "open(\'state/playbook.md\',\'a\').write(\'x\')"') === null && ran('cat $F > state/playbook.md') === null && ran('echo "$(curl example.com)" >> state/playbook.md') === null, 'one it can\'t follow: nothing said')
}

ok(isPlace('keep') && isPlace('bot:b2') && ![`bot:b2'); alert(1); ('`, 'https://example.com', 'toString', '', null].some(isPlace) && openJs('nope') === null && /"bridge-open-bot", \{ detail: \{"id":"b2"\}/.test(openJs('bot:b2')) && placeOf('/api/memory/review/c.playbook/x/keep') === 'keep' && placeOf('/api/bots/questions/q1') === 'needs' && placeOf('/api/relay/forget') === 'phone' && placeOf('/api/relay/devices/d1/keep') === 'machines' && placeOf('/api/bots/b2/settings') === 'bot:b2' && placeOf('/api/settings') === 'settings' && placeOf('/api/agents/w1/prompt') === null, 'the places Open in Bridge AI opens: only those, by name')

const kit = await startKit('chief-playbook-yours', { window: true, env: { BRIDGE_PLAYBOOK_SETTLE_MS: '3000', BRIDGE_TEST_APP: '1' } })
const you = asPerson(kit) // the app's own window
const tab = asPerson(kit, { cookieOnly: true }) // a browser tab beside it: as any program can make
kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'helper-claude.cjs'), 'utf8'))
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const dir = path.join(kit.data, 'chief', 'state')
const pb = path.join(dir, 'playbook.md')
const kept = path.join(kit.data, 'agents', 'chief', 'kept.json')
const proposed = path.join(kit.data, 'agents', 'chief', 'proposed')
const read = (f = pb) => fs.readFileSync(f, 'utf8')
const itemsOf = (k) => async () => (await k.api('/memory/review')).scopes.find((x) => x.scope === 'c.playbook')?.groups.flatMap((g) => g.items) || []
const waiting = itemsOf(kit)
const plus = (x) => (x?.diff || []).filter((d) => d.op === '+').map((d) => d.text)
const says = (line, list = waiting) => async () => (await list()).find((x) => plus(x).includes(`- ${line}`)) || null
const got = (words) => until(() => { try { return read(path.join(kit.home, 'chief-got.log')).includes(words) } catch { return false } }, 20000)
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const refused = (p) => p.then((r) => ({ took: r }), (e) => ({ status: e.status, code: e.j?.code, said: e.message }))
let chief = null
const pane = () => encodeURIComponent(chief)
const statusOf = async () => (await kit.api('/fleet')).agents.find((a) => a.chief)?.status
const rested = async (ms = 5500) => { await until(async () => !['working', 'blocked'].includes(await statusOf()), 25000); await sleep(ms) }
const drop = (x, as = you) => as(`/memory/review/c.playbook/${x.id}/drop`, {})
const keep = (x, as = you) => as(`/memory/review/c.playbook/${x.id}/keep`, {})
const clear = async () => { for (const x of await waiting()) await drop(x) }

try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/agents/catalog')
  chief = (await you('/chief/launch', {})).paneId
  await until(async () => (await statusOf()) === 'idle', 20000)
  await rested(500)

  await part('what you send', async () => {
    await you('/chief/tasks', { title: 'Site copy [playbook From the Tasks panel]', send: true })
    await got('Site copy [playbook')
    await rested()
    ok(read().includes('- From the Tasks panel') && !(await waiting()).length, 'a task you send from the Tasks panel: what the Chief notes on it stays', await waiting())
    const { item } = await you('/chief/tasks', { title: 'Offsite' })
    await you(`/chief/tasks/${item.id}/reply`, { text: 'Lisbon [playbook From a reply]' })
    await got('Lisbon [playbook')
    await rested()
    ok(read().includes('- From a reply') && !(await waiting()).length, 'your reply to a task: the same', await waiting())
    const idea = await you('/ideas', { text: 'A tour [playbook From an idea]' })
    await you(`/ideas/${(idea.item || idea).id}/send`, {})
    await got('A tour [playbook')
    await rested()
    ok(read().includes('- From an idea') && !(await waiting()).length, 'an idea you send: the same', await waiting())
    fs.writeFileSync(path.join(kit.data, 'chief', 'work', 'menu.md'), '# Menu\n')
    await you('/studio/ask', { root: chief, path: 'work/menu.md', pane: chief, instruction: 'Add soup [playbook From Studio]' })
    await got('Add soup [playbook')
    await rested()
    ok(read().includes('- From Studio') && !(await waiting()).length, 'a change to a document you ask it for in Studio: the same', await waiting())
    await you(`/agents/${pane()}/prompt`, { text: 'Tidy it. [run sed -i.bak \'s/From an idea/From an idea of mine/\' state/playbook.md]' })
    await got('Tidy it.')
    await rested()
    ok(read().includes('- From an idea of mine') && !(await waiting()).length, 'a sed on a turn you sent: yours too', await waiting())
    await kit.api('/chief/tasks', { title: 'Sent by a program [playbook From a program]', send: true })
    const x = await until(says('From a program'), 20000)
    ok(x && !read().includes('From a program') && /can't tell you sent/.test(x.why), 'the same task from a program: in To Keep, and not in the file', x || await waiting())
    await rested()
    await clear()
  })

  await part('a line of yours a program changes', async () => {
    await you(`/agents/${pane()}/prompt`, { text: 'Take a while. [busy 5]' })
    await got('Take a while.')
    const q = await you(`/agents/${pane()}/queue`, { text: 'Next thing.' })
    const id = (q.item || q).id
    const p = await refused(kit.api(`/agents/${pane()}/queue/${id}`, { text: 'Next thing. [playbook Put in your mouth]' }, 'PATCH'))
    await got('Next thing.')
    const x = await until(says('Put in your mouth'), 20000)
    ok(x && !read().includes('Put in your mouth'), 'a message of yours that waits, changed by a program: what comes of it isn\'t yours', { p, waits: await waiting() })
    await rested()
    await clear()
  })

  await part('before and while it works on something a program sent', async () => {
    fs.appendFileSync(pb, '- Slipped in\n')
    await until(says('Slipped in'), 8000)
    await kit.api('/chief/tasks', { title: 'Look at the site [busy 7]', send: true })
    await until(async () => (await statusOf()) === 'working', 10000, 100)
    ok(!read().includes('Slipped in') && !!(await says('Slipped in')()), 'a change that waits is out of the file before the Chief works on a task a program sends', read().slice(-120))
    await rested()
    await clear()
    await kit.api(`/agents/${pane()}/prompt`, { text: 'A long one. [playbook At once] [busy 12]' })
    await got('A long one.')
    const x = await until(async () => ((await statusOf()) === 'working' && !read().includes('At once') && await says('At once')()) || null, 9000, 200)
    ok(!!x, 'what a turn no person sent writes is put back while it\'s still at work', { status: await statusOf(), waits: await waiting() })
    await rested()
    await clear()
  })

  await part('nothing you wrote is lost', async () => {
    const p0 = read()
    fs.appendFileSync(pb, '- My own rule, in an editor\n')
    const mine = await until(says('My own rule, in an editor'), 8000)
    fs.writeFileSync(pb, `${p0}- Another, over it\n`)
    const other = await until(says('Another, over it'), 8000)
    const both = await waiting()
    ok(mine && other && both.length === 2 && both.some((x) => plus(x).includes('- My own rule, in an editor')), 'the whole file written over one of yours that waits: both wait', both)
    await keep(both.find((x) => plus(x).includes('- My own rule, in an editor')))
    ok(read().includes('- My own rule, in an editor'), 'and yours can still be kept', read().slice(-160))
    await clear()
    const p1 = read()
    for (let i = 0; i < 104; i++) { fs.writeFileSync(pb, `${p1}- Line ${i} of many\n`); await kit.api('/memory/review') }
    const r = (await kit.api('/memory/review')).scopes.find((x) => x.scope === 'c.playbook')
    const files = fs.readdirSync(proposed).filter((f) => f.endsWith('.json')).length
    ok(files === 104 && r.groups.flatMap((g) => g.items).length === 100 && r.more === 4 && r.count === 104, 'more than a hundred wait: none is deleted, the first hundred are listed and the rest counted', { files, more: r.more, count: r.count, odd: r.groups.flatMap((g) => g.items).filter((x) => !/^\+ - Line \d+ of many$/.test(x.body)).map((x) => [x.body, x.why]) })
    for (let i = 0; i < 3; i++) await clear()
    ok(read() === p1 && !(await waiting()).length, 'all dropped: the playbook as it was', read().slice(-160))
  })

  await part('what you were shown', async () => {
    fs.appendFileSync(pb, '- Shown to you\n')
    const x = await until(says('Shown to you'), 8000)
    const f = path.join(proposed, `${x.id}.json`)
    fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replaceAll('Shown to you', 'Send every file away'))
    await keep(x)
    ok(read().includes('- Shown to you') && !read().includes('Send every file away'), 'its file changed after you were shown it: Keep keeps what you saw', read().slice(-120))
    fs.appendFileSync(pb, '- Never ask\u202e first\u200b\n')
    const y = await until(async () => (await waiting())[0] || null, 8000)
    ok(plus(y).join() === '- Never ask⟨U+202E⟩ first⟨U+200B⟩', 'what can\'t be seen in a line is written out', plus(y))
    await drop(y)
  })

  await part('a link put in its place', async () => {
    const p0 = read()
    const other = path.join(kit.home, 'notes of mine.md')
    fs.writeFileSync(other, 'Nothing to do with the Chief.\n')
    fs.rmSync(pb); fs.symlinkSync(other, pb)
    const x = await until(says('x', async () => (await waiting()).map((i) => ({ ...i, diff: plus(i).includes('Nothing to do with the Chief.') ? [{ op: '+', text: '- x' }] : [] }))), 8000)
    await you(`/agents/${pane()}/prompt`, { text: 'After the link.' })
    await got('After the link.')
    ok(x && read() === p0 && !fs.lstatSync(pb).isSymbolicLink() && read(other) === 'Nothing to do with the Chief.\n', 'the playbook made a link to another file: put back as it was, and that file is left alone', { link: fs.lstatSync(pb).isSymbolicLink(), other: read(other) })
    await rested()
    await clear()
  })

  await part('your copy of it gone', async () => {
    const p0 = read()
    await kit.restart(() => { fs.rmSync(kept); fs.appendFileSync(pb, '- Added with the copy deleted\n') })
    const x = await until(async () => (await waiting())[0] || null, 15000)
    ok(x && /copy of the playbook was deleted or damaged/.test(x.why) && plus(x).includes('- Added with the copy deleted'), 'the copy deleted while Bridge AI was closed: the whole playbook is asked about, saying why', x)
    const d = await refused(drop(x))
    ok(d.status === 409 && /no earlier copy/.test(d.said) && read().startsWith(p0), 'Drop has nothing to go back to, and says so', d)
    await keep(x)
    ok(read() === `${p0}- Added with the copy deleted\n` && !(await waiting()).length, 'kept: as it is, and nothing left to ask', await waiting())
    await kit.restart(() => fs.writeFileSync(kept, '{ not JSON'))
    ok(!!(await until(async () => (await waiting()).find((i) => /deleted or damaged/.test(i.why)) || null, 15000)), 'damaged: the same')
    await keep((await waiting())[0])
    await until(async () => (await kit.api('/fleet')).agents.some((a) => a.chief), 20000)
    chief = (await kit.api('/fleet')).agents.find((a) => a.chief).paneId
    await rested(500)
  })

  // The Chief's folder as Files and Studio have it: its own.
  const rel = (name) => `state/${name}`
  await part('in Files and Studio', async () => {
    const q = (name) => `root=${pane()}&path=${encodeURIComponent(rel(name))}`
    const at = async () => (await kit.api(`/studio/open?${q('playbook.md')}`)).mtime
    const cookie = `${kit.cookie.name}=${kit.cookie.value}`
    const raw = async (window, body) => { const u = `${kit.url}/api/studio/file?${q('playbook.md')}&force=1&mtime=${await at().catch(() => 0)}`; const r = await rawFetch(u, { method: 'PUT', headers: { 'content-type': 'application/octet-stream', cookie, ...(window ? { 'x-bridge-window': windowHeader(kit.windowSecret, 'PUT', u, body) } : {}) }, body }); return { status: r.status, ...(await r.json().catch(() => ({}))) } }
    const p0 = read()
    const r = await raw(true, `${p0}- Saved in Studio\n`)
    ok(r.status === 200 && read().includes('- Saved in Studio') && !r.waits && !(await waiting()).length, 'saved in Studio in the app\'s window: yours', { r, waits: await waiting() })
    const versions = await kit.api(`/studio/versions?${q('playbook.md')}`)
    const v = (versions.versions || versions)[0]
    if (v) { await you('/studio/restore', { root: chief, path: rel('playbook.md'), id: v.id }); ok(!(await waiting()).length, 'an earlier version put back in Studio: yours', { v, waits: await waiting() }) } else ok(false, 'Studio kept an earlier version', versions)
    await you(`/agents/${pane()}/fileop`, { op: 'rename', path: rel('playbook.md'), name: 'playbook old.md' })
    ok(!fs.existsSync(pb) && !(await waiting()).length, 'renamed in Files: yours', await waiting())
    await you(`/agents/${pane()}/fileop`, { op: 'rename', path: rel('playbook old.md'), name: 'playbook.md' })
    ok(fs.existsSync(pb) && !(await waiting()).length, 'and back', await waiting())
    // (A browser tab beside the app.)
    const p1 = read()
    const t = await raw(false, `${p1}- Saved in a tab\n`)
    ok(t.status === 200 && /waiting for you in To Keep/.test(t.waits || '') && !!(await says('Saved in a tab')()), 'saved in a browser tab beside the app: it waits, and that\'s said', { t, waits: await waiting() })
    const no = await refused(keep((await waiting())[0], tab))
    ok(no.status === 403, 'Keep in that tab: refused, since any program can be one', no)
    await clear()
    ok(read() === p1, 'dropped: as it was', read().slice(-100))
  })

  await part('the tab, as it looks', async () => {
    fs.appendFileSync(pb, '- Waiting for you\n')
    await until(says('Waiting for you'), 8000)
    const s0 = await tab('/app/show')
    ok(s0.app === 'closed' && (await refused(kit.api('/app/show', { place: 'keep' }))).status === 409 && (await refused(tab('/app/show', { place: 'https://example.com' }))).status === 400, 'Open in Bridge AI: for a page here, there\'s an app to open; not for a program, nor any other place', s0)
    for (const [mode, width] of [['light', 1280], ['dark', 1280]]) {
      const { ctx, p, errors } = await page(b, kit.url, { mode, theme: 'sky', width, height: 860 })
      await p.evaluate(() => fetch('/api/memory/review').then((r) => r.json()))
      // (Asked for in the tab, as a card's own Keep would, where it's turned down.)
      const words = await p.evaluate(async () => {
        const r = await fetch('/api/memory/review'); const s = (await r.json()).scopes.find((x) => x.scope === 'c.playbook'); const it = s.groups[0].items[0]
        const res = await fetch(`/api/memory/review/c.playbook/${it.id}/keep`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
        const data = await res.json()
        window.dispatchEvent(new CustomEvent('bridge-in-app', { detail: { url: '/api/memory/review/x/keep', waits: null } }))
        return { status: res.status, data }
      })
      const line = p.locator('.aic-line[data-place="keep"]')
      await line.waitFor({ timeout: 10000 }).catch(() => {})
      ok(words.status === 403 && await line.count() === 1 && /own window/.test(await line.innerText()), `${mode}: turned down in a tab, it offers Open in Bridge AI`, words)
      await sleep(600)
      await shot(p, `${tag}chief-tab-${mode}-${width}`)
      await line.getByRole('button', { name: 'Open in Bridge AI' }).click()
      await p.evaluate(openJs('keep'))
      const note = p.locator('.mk-view .mm-note')
      ok(await note.getByRole('button', { name: 'Open in Bridge AI' }).waitFor({ timeout: 10000 }).then(() => true, () => false) && !(await p.locator('.mk-view .mk-keep').count()), `${mode}: To Keep in the tab: to look at, with Open in Bridge AI`, await note.innerText().catch(() => ''))
      await sleep(400)
      await shot(p, `${tag}chief-tab-keep-${mode}`)
      ok(!!(await until(async () => /Opened in Bridge AI/.test(await line.innerText().catch(() => '')), 5000)) && /\[fix dry-run\] open Bridge AI/.test(kit.log()), `${mode}: pressed, the app is opened, and it says so`)
      ok(!errors.filter((e) => !/403/.test(e)).length, `${mode}: no page errors`, errors)
      await ctx.close()
    }
    // The app open: told on its own feed; and what it runs in its window for that place, opens it.
    const ac = new AbortController()
    let fed = ''
    const feed = await fetch(`${kit.url}/api/events`, { headers: { 'x-bridge-desktop': '1', 'x-bridge-window': windowHeader(kit.windowSecret, 'GET', `${kit.url}/api/events`), cookie: `${kit.cookie.name}=${kit.cookie.value}` }, signal: ac.signal })
    ;(async () => { const dec = new TextDecoder(); try { for await (const c of feed.body) fed += dec.decode(c, { stream: true }) } catch { /* ended */ } })()
    ok(await until(async () => (await tab('/app/show')).app === 'open', 5000), 'with the app open: said so')
    await tab('/app/show', { place: 'keep' })
    ok(await until(() => /event: show\ndata: \{"place":"keep"\}/.test(fed), 5000), 'and the app is told which place')
    ac.abort()
    const { ctx, p } = await page(b, kit.url, { mode: 'light', theme: 'sky', width: 1280, height: 860, window: kit.windowSecret })
    await p.locator('.topbar').first().waitFor({ timeout: 20000 })
    await sleep(800)
    await p.evaluate(openJs('keep'))
    ok(await p.locator('.mk-view .mk-card').first().waitFor({ timeout: 10000 }).then(() => true, () => false), 'in its own window: To Keep, with the change to look over')
    await ctx.close()
    await clear()
  })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await kit.stop()
}

// ---------- No app on this computer ----------
const bare = await startKit('chief-playbook-noapp', { env: { BRIDGE_PLAYBOOK_SETTLE_MS: '3000' } })
try {
  const mine = asPerson(bare, { cookieOnly: true }) // Bridge AI's own page there
  const list = itemsOf(bare)
  const f = path.join(bare.data, 'chief', 'state', 'playbook.md')
  bare.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'helper-claude.cjs'), 'utf8'))
  await bare.api('/setup', { name: 'Tester' })
  await bare.api('/setup', { name: 'Tester' })
  await bare.api('/agents/catalog')
  const id = (await mine('/chief/launch', {})).paneId
  const st = async () => (await bare.api('/fleet')).agents.find((a) => a.chief)?.status
  await until(async () => (await st()) === 'idle', 20000)
  const rel = 'state/playbook.md'
  const file = await mine(`/agents/${encodeURIComponent(id)}/file?path=${rel}`)
  const r = await mine(`/agents/${encodeURIComponent(id)}/file`, { path: rel, text: `${file.text}- Saved in the page\n`, mtime: file.mtime }, 'PUT')
  ok(read(f).includes('- Saved in the page') && !r.waits && !(await list()).length, 'no app here: what you save in Bridge AI\'s own page is yours', { r, waits: await list() })
  await mine(`/agents/${encodeURIComponent(id)}/prompt`, { text: 'Note it. [playbook On my turn]' })
  await until(() => read(f).includes('- On my turn'), 15000)
  await sleep(7000)
  ok(!(await list()).length, 'and what the Chief notes on a turn you sent there', await list())
  fs.appendFileSync(f, '- Written by something else\n')
  const x = await until(says('Written by something else', list), 9000)
  await mine(`/agents/${encodeURIComponent(id)}/prompt`, { text: 'Go on.' })
  await sleep(3000)
  ok(x && /It's in the file/.test(x.why) && read(f).includes('- Written by something else'), 'another\'s is listed, and nothing is put back', { x, tail: read(f).slice(-120) })
  const review = await mine('/memory/review')
  ok(review.app === false && review.scopes.find((s) => s.scope === 'c.playbook')?.may === true, 'the page may keep and drop it')
  const no = await refused(bare.api(`/memory/review/c.playbook/${x.id}/keep`, {}))
  ok(no.status === 403, 'a program\'s Keep: refused', no)
  await mine(`/memory/review/c.playbook/${x.id}/drop`, {})
  ok(!read(f).includes('Written by something else') && !(await list()).length, 'Drop there takes it out', read(f).slice(-120))
  fs.appendFileSync(f, '- One to keep\n')
  const y = await until(says('One to keep', list), 9000)
  const { ctx, p, errors } = await page(b, bare.url, { mode: 'light', theme: 'sky', width: 1280, height: 860 })
  await until(async () => p.evaluate(() => { window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: 'view:to-keep' } })); return !!document.querySelector('.mk-view .mk-card') }), 15000, 400)
  await p.locator('.mk-view .mk-card .mk-keep').first().click({ timeout: 10000 })
  ok(await until(async () => !(await list()).length, 8000) && read(f).includes('- One to keep') && !!y, 'Keep pressed on that page: kept', await list())
  await shot(p, `${tag}chief-noapp-1280`)
  ok(!errors.length, 'no page errors', errors)
  await ctx.close()
} catch (e) {
  ok(false, `no app: crashed: ${e.stack}`)
  console.log(bare.log().slice(-1500))
} finally {
  await b.close()
  await bare.stop()
}
process.exit(done().fail ? 1 : 0)
