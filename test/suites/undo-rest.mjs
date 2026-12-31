// Undo and Recently Deleted for the rest of the app (server/trash.js records and also, server/undoonce.js,
// src/components/trash/kept.js, src/undoable.js), in Chromium and WebKit; meetings are undo.mjs's.
// Kept 30 days: a whiteboard with its versions, a dictation with its recording, a routine, an idea, a
// saved prompt, a design pack, a widget on Home with its routine and its place, a reminder, a pointer, a
// bot without its tokens, a thing a bot remembers. Each deleted through its own route, gone from where it
// was, in Recently Deleted for a person only, and back as it was, by Restore or by the key its answer had;
// each kind stopped halfway, both ways, or done only in part: put back whole, or still there, never over
// what's newer. A name taken meanwhile keeps both. A project's memory note, with a
// trash of its own, listed, restored and deleted with the rest. Never kept: what was said into a password
// box, and all dictations deleted at once. Undone by its key: a name in memory (kept too: undo-memory.mjs),
// and, with no Recently Deleted, a place, a stock, a message waiting, one of your own agents, a closed agent off the list. On the page: the note
// with Undo and ⌘Z for some of each, and the list, on a computer and a phone, light and dark.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { startKit, checks, until, sleep, browser, page, shot, spills, phoneFaults, rawFetch, asPerson, ROOT } from '../lib/harness.mjs'

const { ok, done } = checks('undo-rest')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const AGENT = { name: 'Made Up', command: 'madeup --tui', firstMessage: 'last' }
const kit = await startKit('undo-rest', {
  window: true,
  config: { name: 'Tester', home: { on: true }, trials: { 'slack-bot': true, 'home-widgets': true, routines: true, 'ask-anywhere': true } },
  // (Nothing answers there: no bot here is ever connected.)
  env: ({ data }) => {
    // One with a Slack app of its own.
    const at = path.join(data, 'bots', 'b1')
    fs.mkdirSync(at, { recursive: true })
    fs.writeFileSync(path.join(at, 'bot.json'), JSON.stringify({ name: 'Atlas', description: 'Says where the launch stands', who: 'named', askers: [{ id: 'U0DANA', name: 'Dana' }], createdAt: '2026-11-01T00:00:00.000Z' }))
    fs.writeFileSync(path.join(at, 'instructions.md'), '# Atlas\n\nSay where the launch stands.\n')
    fs.writeFileSync(path.join(at, 'slack.json'), JSON.stringify({ appToken: 'xapp-made-up', botToken: 'xoxb-made-up', team: { id: 'T0TEST', name: 'Acme Test' }, since: String(Date.now() / 1000 - 60) }), { mode: 0o600 })
    return { BRIDGE_SLACK_URL: 'http://127.0.0.1:9', BRIDGE_DISCORD_URL: 'http://127.0.0.1:9', BRIDGE_TEAMS_URL: 'http://127.0.0.1:9' }
  },
})
const { api, app } = kit
const D = kit.data
const read = (f) => { try { return fs.readFileSync(path.join(D, f), 'utf8') } catch { return null } }
const err = async (fn) => { try { await fn(); return null } catch (e) { return { status: e.status, text: e.message } } }
const bin = async () => (await app('/trash')).items
const del = (p) => app(p, null, 'DELETE')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: ran to its end`, String(e.stack || e).slice(0, 700)) } }
const WAV = Buffer.concat([Buffer.from('RIFF'), Buffer.from([100, 0, 0, 0]), Buffer.from('WAVEfmt '), Buffer.from([16, 0, 0, 0, 1, 0, 1, 0, 0x80, 0x3e, 0, 0, 0, 0x7d, 0, 0, 2, 0, 16, 0]), Buffer.from('data'), Buffer.from([64, 0, 0, 0]), Buffer.alloc(64, 3)])

try {
  await api('/setup', { name: 'Tester' })
  const hop = await rawFetch((await api('/browser-link', {})).url, { redirect: 'manual' })
  const cookie = String(hop.headers.get('set-cookie') || '').split(';')[0]
  const tab = async (p, body, method = body ? 'POST' : 'GET') => { const r = await rawFetch(`${kit.url}/api${p}`, { method, headers: { cookie, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, j: await r.json().catch(() => null) } }

  // ---------- One of each ----------
  // -> { kind, title, path, live(): what there is of it now, or null }
  const pick = async (p, f) => (await app(p))[f] || []
  const made = {
    async idea(text) { const x = await api('/ideas', { text }); const it = (await pick('/ideas', 'items')).find((y) => y.text === text) || x; return { title: text, path: `/ideas/${it.id}`, live: () => (read('ideas.md') || '').split('\n').find((l) => l.includes(text)) || null, all: () => read('ideas.md') } },
    async prompt(name) { const x = await api('/prompts', { name, text: `Do ${name}` }); return { title: name, path: `/prompts/${x.id}`, live: () => { const l = JSON.parse(read('prompts.json') || '[]').find((y) => y.id === x.id); return l ? JSON.stringify(l) : null }, all: () => read('prompts.json') } },
    async routine(name) { const x = await api('/routines', { name, command: `Look at ${name}`, cwd: '~', schedule: 'weekdays at 8:00', auto: true }); const id = x.id || x.routine?.id; return { id, title: name, path: `/routines/${id}`, live: () => { const l = JSON.parse(read('routines.json') || '{}').routines?.find((y) => y.name === name); if (!l) return null; const { since, ...r } = l; return JSON.stringify(r) } } },
    async pack(name) { const x = (await api('/studio/packs', { name, colors: { accent: '#336699' } })).packs.find((y) => y.name.startsWith(name.slice(0, 30))); return { title: x.name, path: `/studio/packs/${x.id}`, live: () => { const l = JSON.parse(read('studio/packs.json') || '{}').packs?.find((y) => y.id === x.id); return l ? JSON.stringify(l) : null }, all: () => read('studio/packs.json') } },
    async pointer(words) { const x = await api('/pointers', { words, to: { kind: 'link', ref: 'https://example.com/deck' } }); return { title: words, path: `/pointers/${x.id}`, live: () => { const l = JSON.parse(read('pointers.json') || '{}').items?.find((y) => y.id === x.id); return l ? JSON.stringify(l) : null }, all: () => read('pointers.json') } },
    async reminder(text) { const at = new Date(Date.now() + 864e5).toISOString(); const r = await app('/ask', { text: `Remind me to ${text}`, at }); const x = (await pick('/reminders', 'reminders')).find((y) => y.text.toLowerCase().includes(text.toLowerCase())); if (!x) throw new Error(`no reminder: ${JSON.stringify(r)}`); return { title: x.text, path: `/reminders/${x.id}`, live: () => { const l = JSON.parse(read('reminders.json') || '[]').find((y) => y.id === x.id); return l ? JSON.stringify(l) : null } } },
    async dictation(text) {
      await api('/settings', { dictation: { keepAudio: true } }, 'PATCH')
      const x = await api('/dictations', { text, ms: 900, how: 'copied' })
      const kept = await fetch(`${kit.url}/api/dictations/${x.id}/audio`, { method: 'POST', headers: { 'content-type': 'audio/wav' }, body: WAV }).then((r) => r.json())
      if (!kept.kept) throw new Error(`its recording wasn't kept: ${JSON.stringify(kept)}`)
      const wav = path.join(D, 'dictations', 'audio', `${x.id}.wav`)
      const months = () => (fs.existsSync(path.join(D, 'dictations')) ? fs.readdirSync(path.join(D, 'dictations')) : []).filter((f) => /jsonl$/.test(f)).map((f) => read(`dictations/${f}`)).join('')
      return { id: x.id, wav, title: text, path: `/dictations/${x.id}`, live: () => (months().includes(text) ? `${text}|${fs.existsSync(wav)}` : fs.existsSync(wav) ? 'only its recording' : null) }
    },
    async board(title) {
      const x = await api('/boards', { title })
      const id = x.id || title
      fs.mkdirSync(path.join(D, 'boards', '.versions', id), { recursive: true })
      fs.writeFileSync(path.join(D, 'boards', '.versions', id, 'index.json'), JSON.stringify({ versions: [{ id: 'v1', at: new Date().toISOString(), by: 'you', size: 400, from: 1 }] }))
      return { id, title: id, path: `/boards/${encodeURIComponent(id)}`, live: () => { const f = read(`boards/${id}.excalidraw`), v = read(`boards/.versions/${id}/index.json`); return f == null && v == null ? null : `${f}|${v}` } }
    },
    async widget(title) {
      const r = await app('/home-widgets', { widget: { title, kind: 'agent', view: 'text', prompt: 'My day', from: 'My day', refresh: { schedule: 'weekdays at 8:00', model: 'openai:gpt-5' } } })
      const id = r.widget.id
      const has = (await app('/home')).layouts?.computer
      await app('/home-layout', { for: 'computer', tiles: [`w:${id}`, ...(has?.tiles || [])] })
      const layout = () => (JSON.parse(read('home.json') || '{}').layouts || {})
      return { id, title, path: `/home-widgets/${id}`, live: () => { const w = read(`widgets/${id}.json`), rt = JSON.parse(read('routines.json') || '{}').routines?.find((y) => y.widget === id), on = Object.values(layout()).some((l) => l?.tiles?.[0] === `w:${id}`); return w == null && !rt && !on ? null : JSON.stringify([!!w, !!rt, on, w && JSON.parse(w).title]) } }
    },
  }
  const KINDS = ['idea', 'prompt', 'routine', 'pack', 'pointer', 'reminder', 'dictation', 'board', 'widget']

  await part('Each kind', async () => {
    for (const kind of KINDS) {
      await part(kind, async () => {
        for (const n of ['One', 'Three']) await made[kind](`${n} of ${kind}`)
        const x = await made[kind](`Two of ${kind}`)
        const was = x.live(), whole = x.all?.()
        const r = await del(x.path)
        ok(was && r.kept && r.undo && x.live() == null, `${kind}: deleted, and gone from where it was`, [was, x.live(), r])
        const it = (await bin()).find((y) => y.id === r.kept)
        ok(it?.kind === kind && it.title === x.title && Math.round((Date.parse(it.until) - Date.parse(it.at)) / 864e5) === 30, `${kind}: in Recently Deleted, by name, for 30 days`, it)
        const [a, c, d] = [await err(() => api('/trash/restore', { ids: [r.kept] })), await tab('/trash/restore', { ids: [r.kept] }), await tab('/trash')]
        ok(a?.status === 403 && c.status === 403 && !JSON.stringify(d.j).includes(x.title), `${kind}: a program or a browser tab can't put it back, and isn't told of it`, [a, c, d])
        await app('/trash/restore', { ids: [r.kept] })
        ok(x.live() === was && (!whole || x.all() === whole), `${kind}: restored as it was, where it was`, [was, x.live()])
        // Undo where it was deleted: a program's, or a tab's, for that one.
        const u = await tab(x.path, null, 'DELETE')
        if (kind === 'reminder') ok(u.status === 403 && x.live() === was, 'reminder: only you delete one', u)
        else {
          const back = await tab('/trash/restore', { ids: [u.j.kept], keys: { [u.j.kept]: u.j.undo } })
          ok(u.status === 200 && back.status === 200 && x.live() === was, `${kind}: deleted from a browser tab, its own Undo puts it back`, [u, back, x.live()])
        }
      })
    }
    ok(!(await bin()).length, 'nothing of them is left in Recently Deleted', await bin())
  })

  await part('Stopped halfway', async () => {
    const all = {}
    for (const kind of ['idea', 'prompt', 'routine', 'pack', 'pointer', 'reminder', 'dictation', 'board', 'widget']) { all[kind] = await made[kind](`Halfway ${kind}`); all[kind].was = all[kind].live() }
    const at = (id) => ['.trash', 'boards/.trash', 'dictations/.trash'].map((d) => path.join(D, d, id, 'entry.json')).find((f) => fs.existsSync(f))
    const set = (id, state) => { const f = at(id); fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), state })) }
    for (const k of Object.keys(all)) all[k].kept = (await del(all[k].path)).kept
    // Restoring, stopped before anything was put back: the next start does it.
    await kit.crash(() => { for (const k of Object.keys(all)) set(all[k].kept, 'back') })
    ok(await until(() => Object.values(all).every((x) => x.live() === x.was && !at(x.kept)), 15000, 200), 'restoring, stopped: the next start puts each back, once', Object.entries(all).filter(([, x]) => x.live() !== x.was || at(x.kept)).map(([k, x]) => [k, x.was, x.live()]))
    // Deleting, stopped once its entry was written: the next start finishes it.
    const saved = {}
    for (const k of ['idea', 'prompt', 'routine', 'pack', 'pointer', 'reminder']) { saved[k] = {}; for (const f of ['ideas.md', 'prompts.json', 'routines.json', 'studio/packs.json', 'pointers.json', 'reminders.json']) saved[k][f] = read(f) }
    for (const k of Object.keys(saved)) all[k].kept = (await del(all[k].path)).kept
    await kit.crash(() => { for (const [f, text] of Object.entries(saved.idea)) fs.writeFileSync(path.join(D, f), text); for (const k of Object.keys(saved)) set(all[k].kept, 'going') })
    ok(await until(() => Object.keys(saved).every((k) => all[k].live() == null && JSON.parse(fs.readFileSync(at(all[k].kept), 'utf8')).state === 'in'), 15000, 200), 'deleting, stopped: the next start finishes it', Object.keys(saved).map((k) => [k, all[k].live()]))
    await app('/trash/delete', { all: true })
    ok(!(await bin()).length && Object.keys(saved).every((k) => all[k].live() == null), 'and Delete All Now empties it')
  })

  await part('A name taken meanwhile', async () => {
    const r1 = await made.routine('Weekly look'), b1 = await made.board('Roadmap')
    const [r, w] = [await del(r1.path), await del(b1.path)]
    await made.routine('Weekly look'); const b2 = await made.board('Roadmap'); const new2 = b2.live()
    const back = (await app('/trash/restore', { ids: [r.kept, w.kept] })).done
    const rs = JSON.parse(read('routines.json')).routines.filter((x) => x.name === 'Weekly look')
    ok(b2.live() === new2 && back[1]?.board === 'Roadmap 2' && read('boards/Roadmap 2.excalidraw') && read('boards/.versions/Roadmap 2/index.json'), 'a whiteboard comes back beside the new one, with its versions', back)
    ok(rs.length >= 1 && new Set(rs.map((x) => x.id)).size === rs.length, 'and so does a routine', rs.map((x) => x.id))
  })

  await part('Dictations', async () => {
    const pw = await made.dictation('A made-up password')
    const r = await del(`${pw.path}?now=1`)
    ok(!r.kept && pw.live() == null && !(await bin()).some((x) => x.kind === 'dictation'), 'said into a password box: kept nowhere', r)
    const x = await made.dictation('Call the plumber'), y = await made.dictation('Buy milk')
    const gone = await del(x.path)
    // (An earlier version's page puts it back with what it was told.)
    // (Its id alone, which any program could know, gives nothing back.)
    const only = await err(() => api('/dictations', { restore: { id: x.id } }))
    ok(only && x.live() == null && (await bin()).length === 1, 'its id alone doesn\'t put it back', [only, x.live()])
    await api('/dictations', { restore: gone.deleted })
    ok(/true$/.test(x.live()) && !(await bin()).length, 'put back by an earlier version of the page: its recording too', x.live())
    await del(x.path)
    await app('/dictations', null, 'DELETE')
    ok(!(await bin()).length && !fs.existsSync(path.join(D, 'dictations')) && y.live() == null, 'Delete All Dictations takes the ones waiting too, at once')
  })

  await part('A bot', async () => {
    const x = await app('/bots', { name: 'Helpdesk', description: 'Answers questions' })
    const id = x.id || x.bot?.id
    await app(`/bots/${id}/settings`, { instructions: 'Be brief, and say where it came from.' })
    await app(`/bots/${id}/memory`, { text: 'Refunds take five days' })
    const mem = JSON.parse(read(`bots/${id}/memory.json`)).items[0]
    // One thing it remembers.
    const m = await del(`/bots/${id}/memory/${mem.id}`)
    ok(m.kept && !JSON.parse(read(`bots/${id}/memory.json`)).items.length && (await bin()).find((y) => y.id === m.kept)?.of === 'Helpdesk', 'a thing it remembers, deleted: in Recently Deleted, saying whose', m)
    await app('/trash/restore', { ids: [m.kept] })
    ok(JSON.stringify(JSON.parse(read(`bots/${id}/memory.json`)).items[0]) === JSON.stringify(mem), 'and back')
    // The whole bot.
    const was = { set: JSON.parse(read(`bots/${id}/bot.json`)), ins: read(`bots/${id}/instructions.md`), mem: read(`bots/${id}/memory.json`) }
    const r = await del(`/bots/${id}`)
    const f = path.join(D, '.trash', r.kept || 'none', 'entry.json')
    ok(r.kept && !read(`bots/${id}/bot.json`) && !read(`bots/${id}/instructions.md`) && (process.platform === 'win32' || (fs.statSync(f).mode & 0o77) === 0), 'a bot, deleted: kept, readable by you only', r)
    ok((await app('/bots')).deleted?.some((y) => y.id === id), 'its record is still under Deleted Bots')
    const back = (await app('/trash/restore', { ids: [r.kept] })).done[0]
    const now = JSON.parse(read(`bots/${id}/bot.json`) || '{}')
    ok(back?.bot === id && now.name === 'Helpdesk' && read(`bots/${id}/instructions.md`) === was.ins && read(`bots/${id}/memory.json`) === was.mem && !fs.existsSync(path.join(D, 'bots', id, 'deleted.json')), 'restored: its name, instructions and what it remembers', [back, now])
    ok(!now.paused && !back.connect, 'and not paused, as it had no app of its own to connect again', back)
    ok((await app('/bots')).bots?.some((y) => y.id === id) && !(await app('/bots')).deleted?.some((y) => y.id === id) && (await app(`/bots/${id}/memory`)).items.length === 1, 'and it is among your bots again')
    const lines = fs.readdirSync(path.join(D, 'bots', id, 'trace')).filter((n) => n.endsWith('.jsonl')).flatMap((n) => read(`bots/${id}/trace/${n}`).split('\n').filter(Boolean).map((l) => JSON.parse(l))).filter((e) => e.setting === 'deleted')
    ok(lines.length === 2 && lines[1].new === 'no' && (await app(`/bots/${id}/activity`)).integrity.ok, 'its record says it was deleted and restored, and still holds', lines)
    // With its history: what people said to it isn't kept either.
    fs.writeFileSync(path.join(D, 'bots', id, 'people.json'), '{"people":{"U1":{"kept":"Quillfeather"}}}')
    const h = await del(`/bots/${id}?history=1`)
    ok(!/Quillfeather/.test(fs.readFileSync(path.join(D, '.trash', h.kept, 'entry.json'), 'utf8')), 'deleted with its history: nor is what people said to it')
    await app('/trash/delete', { ids: [h.kept] })
  })

  await part('A bot, by whom, and what it must not come back with', async () => {
    const x = await app('/bots', { name: 'Porter', description: 'Answers questions' })
    const id = x.id || x.bot?.id
    const said = (name) => fs.readdirSync(path.join(D, 'bots', name, 'trace')).filter((n) => n.endsWith('.jsonl')).flatMap((n) => read(`bots/${name}/trace/${n}`).split('\n').filter(Boolean).map((l) => JSON.parse(l))).filter((e) => e.setting === 'deleted').map((e) => `${e.old ? 'restored' : 'deleted'} by ${e.by}`)
    fs.writeFileSync(path.join(D, 'bots', id, 'people.json'), JSON.stringify({ v: 1, people: { U0DANA: { name: 'Dana', at: new Date().toISOString(), kept: [{ q: 'q1', conv: 'c', at: new Date().toISOString(), where: null, asked: 'Quillfeather', answered: 'Yes' }], proposed: [] } } }))
    let r = await del(`/bots/${id}`)
    await del(`/bots/${id}/history`)
    ok(!/Quillfeather/.test(fs.readFileSync(path.join(D, '.trash', r.kept, 'entry.json'), 'utf8')), 'its activity history deleted after it: what people said to it goes from Recently Deleted too')
    await app('/trash/restore', { ids: [r.kept] })
    ok(read(`bots/${id}/bot.json`) && !/Quillfeather/.test(read(`bots/${id}/people.json`) || ''), 'and doesn\'t come back with it')
    // By a program, with the key it was given.
    r = await api(`/bots/${id}`, null, 'DELETE')
    await api('/trash/restore', { ids: [r.kept], keys: { [r.kept]: r.undo } })
    ok(said(id).slice(-3).join() === 'restored by Tester,deleted by a program,restored by a program', 'its record says who restored it: you, or a program', said(id))
    // One with an app of its own, while a shared connection is there.
    const conn = path.join(D, 'connections', 'c8')
    fs.mkdirSync(conn, { recursive: true })
    fs.writeFileSync(path.join(conn, 'connection.json'), JSON.stringify({ name: 'Porter', platform: 'slack', bot: id, shared: false, createdAt: new Date().toISOString() }))
    fs.writeFileSync(path.join(conn, 'slack.json'), JSON.stringify({ appToken: 'xapp-made-up', botToken: 'xoxb-made-up', team: { id: 'T0TEST', name: 'Acme Test' } })) // private-ok: made-up tokens
    await kit.restart()
    const shared = await app('/connections', { platform: 'slack', name: 'Everyone' })
    const on = async () => (await api('/connections')).connections.map((c) => ({ ...c, there: (c.bots || []).map((b) => b.id || b) }))
    r = await api(`/bots/${id}`, null, 'DELETE')
    await api('/trash/restore', { ids: [r.kept], keys: { [r.kept]: r.undo } })
    const paused = JSON.parse(read(`bots/${id}/bot.json`)).paused
    await app(`/bots/${id}/settings`, { paused: false })
    const all = await on(), own = all.find((c) => c.id !== shared.id && c.there.includes(id))
    ok(paused && own && !fs.existsSync(path.join(D, 'connections', own.id, 'slack.json')) && !all.find((c) => c.id === shared.id).there.includes(id), 'restored by a program and resumed: on a connection of its own with no tokens, not on your shared one', all.map((c) => [c.id, c.name, c.there]))
    await app(`/connections/${shared.id}`, null, 'DELETE')
    await del(`/bots/${id}`)
    await app('/trash/delete', { all: true })
  })

  const locked = async (dir, fn) => { fs.chmodSync(path.join(D, dir), 0o500); try { return await fn() } finally { fs.chmodSync(path.join(D, dir), 0o700) } }
  await part('A bot, on a connection it wasn\'t on', async () => {
    const mk = async (name) => { const x = await app('/bots', { name, description: 'Answers' }); return x.id || x.bot?.id }
    const paused = (id) => JSON.parse(read(`bots/${id}/bot.json`)).paused === true
    const on = async (cid, id) => ((await api('/connections')).connections.find((c) => c.id === cid)?.bots || []).some((y) => (y.id || y) === id)
    const id = await mk('Usher')
    let r = await del(`/bots/${id}`)
    const every = await app('/connections', { platform: 'slack', name: 'Everyone' })
    const { ctx, p } = await page(b, kit.url, { window: kit.windowSecret, width: 1440, height: 900 })
    await p.locator('.rail-nav-btn').first().waitFor({ timeout: 20000 })
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'deleted' } })))
    await p.locator('.rd-row', { hasText: 'Usher' }).locator('.btn').click()
    const said = await until(async () => { const x = await p.locator('.undo-note').innerText().catch(() => ''); return /Usher is back/.test(x) && x }, 8000, 60)
    await sleep(400); await shot(p, `${tag}undo-rest-bot-onto`)
    await ctx.close()
    ok(paused(id) && await on(every.id, id) && /^Usher is back, paused: it's now on Everyone, which it wasn't on before\. To let it answer there, press Resume in its Settings\./.test(said || ''), 'on no connection when it was deleted, and a shared one made since: back paused, and it says why', [said, paused(id)])
    await app(`/bots/${id}/settings`, { paused: false })
    r = await del(`/bots/${id}`)
    let back = (await app('/trash/restore', { ids: [r.kept] })).done[0]
    ok(!paused(id) && !back.onto && !back.connect, 'on the same one as when it was deleted: back as it was, not paused', back)
    await del(`/bots/${id}`)
    await app(`/connections/${every.id}`, null, 'DELETE')
    // One made for some of your bots, then used for all of them.
    fs.mkdirSync(path.join(D, 'connections', 'c7'), { recursive: true })
    fs.writeFileSync(path.join(D, 'connections', 'c7', 'connection.json'), JSON.stringify({ name: 'Some of them', platform: 'slack', shared: true, only: ['b77'], createdAt: new Date().toISOString() }))
    await kit.restart()
    const two = await mk('Usher Two'), was = await on('c7', two)
    r = await api(`/bots/${two}`, null, 'DELETE')
    await app('/connections/c7', { only: null }, 'PATCH')
    back = (await api('/trash/restore', { ids: [r.kept], keys: { [r.kept]: r.undo } })).done[0]
    ok(!was && await on('c7', two) && paused(two) && back.onto?.join() === 'Some of them', 'one used for all your bots since, restored by a program: paused too', [was, back, paused(two)])
    await del(`/bots/${two}`)
    await app('/connections/c7', null, 'DELETE')
    await app('/trash/delete', { all: true })
  })

  if (process.platform !== 'win32') await part('Only part of deleting it done', async () => {
    // Deleting: its first part is out, and the next can't be.
    const w = await made.widget('Half a widget'), was = w.live()
    const e1 = await locked('.', () => err(() => del(w.path)))
    ok(/couldn't be deleted/.test(e1?.text) && w.live() === was && !(await bin()).length, 'a widget whose routine can\'t be taken out: it says so, and it\'s all there', [e1, was, w.live()])
    const conn = path.join(D, 'connections', 'c9')
    fs.mkdirSync(conn, { recursive: true })
    const b = await app('/bots', { name: 'Porter Two', description: 'Answers' }), id = b.id || b.bot?.id
    fs.writeFileSync(path.join(conn, 'connection.json'), JSON.stringify({ name: 'Own', platform: 'slack', bot: id, shared: false, createdAt: new Date().toISOString() }))
    await kit.restart()
    const e2 = await locked('connections', () => err(() => del(`/bots/${id}`)))
    ok(/couldn't be deleted.*It's paused now/.test(e2?.text) && read(`bots/${id}/bot.json`) && read(`bots/${id}/instructions.md`) && !(await bin()).length, 'a bot whose connection can\'t be: it says so, and that it\'s paused, and it\'s all there', [e2, await bin()])
    await del(`/bots/${id}`)
    await app('/trash/delete', { all: true })
  })
  if (process.platform !== 'win32') await part('Restored, and its folder in Recently Deleted can\'t go yet', async () => {
    const b = await app('/bots', { name: 'Porter Three', description: 'Answers' }), id = b.id || b.bot?.id
    const r = await del(`/bots/${id}`)
    const back = await locked('.trash', () => app('/trash/restore', { ids: [r.kept] }))
    await app(`/bots/${id}/settings`, { description: 'Changed since' })
    ok(back.done?.length === 1 && !back.failed.length && !(await bin()).length, 'restored, with what\'s left of it stuck: it says it\'s back, and isn\'t listed', back)
    await kit.crash(() => {})
    ok(JSON.parse(read(`bots/${id}/bot.json`)).description === 'Changed since' && await until(() => !fs.existsSync(path.join(D, '.trash', r.kept)), 8000, 100), 'the next start doesn\'t restore it again over what you changed since: it clears it', read(`bots/${id}/bot.json`))
    await del(`/bots/${id}`)
  })
  if (process.platform !== 'win32') await part('Restored in two tries, with its name taken', async () => {
    const r = await del((await made.board('Floor plan')).path)
    const now = await made.board('Floor plan'), has = now.live()
    const no = await locked('boards/.versions', () => app('/trash/restore', { ids: [r.kept] }))
    const yes = await app('/trash/restore', { ids: [r.kept] })
    ok(no.failed?.length === 1 && yes.done?.[0]?.board === 'Floor plan 2' && now.live() === has && read('boards/.versions/Floor plan 2/index.json'), 'a whiteboard restored at the second try: beside the new one, whose versions stay', [no, yes, fs.readdirSync(path.join(D, 'boards', '.versions'))])
  })
  if (process.platform !== 'win32') await part('Restored in two tries: nothing of it here between them', async () => {
    const r = await del((await made.board('Seating plan')).path)
    await made.board('Seating plan')
    await locked('boards/.versions', () => app('/trash/restore', { ids: [r.kept] }))
    const half = read('boards/Seating plan 2.excalidraw')
    // One of that name made meanwhile, with versions of its own.
    const mine = await made.board('Seating plan 2')
    fs.writeFileSync(path.join(D, 'boards', '.versions', mine.id, 'index.json'), JSON.stringify({ versions: [{ id: 'v9', at: new Date().toISOString(), by: 'you', size: 401, from: 1 }] }))
    const has = mine.live()
    const yes = await app('/trash/restore', { ids: [r.kept] })
    ok(half == null && yes.done?.length === 1 && yes.done[0].board !== mine.id && mine.live() === has && /"v1"/.test(read(`boards/.versions/${yes.done[0].board}/index.json`) || ''), 'a whiteboard whose restore failed isn\'t half here, and at the second try a new one\'s versions stay', [half != null, yes, fs.readdirSync(path.join(D, 'boards', '.versions'))])
  })
  if (process.platform !== 'win32') await part('Nothing of it could be deleted: it stays, with what you write in it since', async () => {
    const list = [
      ['prompt', '.', (x) => api(x.path, { text: 'Rewritten since' }, 'PATCH')],
      ['reminder', '.', (x) => app(x.path, { text: 'Rewritten since' }, 'PATCH')],
      ['pack', 'studio', async (x) => { const p = (await api('/studio/packs')).packs.find((y) => x.path.endsWith(y.id)); await api('/studio/packs', { ...p, name: 'Rewritten since' }) }],
      ['pointer', '.', (x) => api(x.path, { words: 'Rewritten since' }, 'PATCH')],
      ['widget', 'widgets', (x) => { const f = path.join(D, 'widgets', `${x.id}.json`); fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), title: 'Rewritten since' })) }],
    ]
    const xs = []
    for (const [kind, dir, change] of list) {
      const x = await made[kind](`Kept ${kind}`)
      const e = await locked(dir, () => err(() => del(x.path)))
      const there = x.live()
      await change(x)
      xs.push({ kind, x, e, there })
    }
    const b = await bin()
    await kit.crash(() => {})
    await until(async () => (await err(() => api('/prompts'))) == null, 15000, 100); await sleep(500)
    const after = await bin()
    for (const { kind, x, e, there } of xs) ok(/^It couldn't be deleted/.test(e?.text) && there && /Rewritten since/.test(x.live() || '') && ![...b, ...after].some((y) => y.kind === kind), `${kind}: it couldn't be deleted, and it's there after the next start, as you changed it`, [e, !!there, x.live(), after.map((y) => [y.kind, y.title])])
    for (const { x } of xs) await del(x.path)
    await app('/trash/delete', { all: true })
  })
  // (It couldn't be written that it was done.)
  await part('Deleted, and a new one with its id made before the next start', async () => {
    const one = await made.routine('Morning look')
    const r = await del(one.path)
    const two = await made.routine('Morning look')
    const f = path.join(D, '.trash', r.kept, 'entry.json')
    const def = JSON.parse(read('routines.json')).routines.find((y) => y.name === 'Morning look')
    // (Made at another moment than the first, as a new one is.)
    await kit.crash(() => { fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), state: 'going' })) })
    ok(one.id === two.id && await until(() => JSON.parse(fs.readFileSync(f, 'utf8')).state === 'in', 8000, 100) && JSON.stringify(JSON.parse(read('routines.json')).routines.find((y) => y.id === two.id)) === JSON.stringify(def), 'the next start doesn\'t delete a new routine that has the deleted one\'s id', [one.id, two.id, def])
    await app('/trash/delete', { all: true })
  })

  await part('A routine every few weeks', async () => {
    // Every two weeks, set last week: this week isn't its week, next week is.
    const x = await made.routine('Every other week')
    const set = (y) => { const all = JSON.parse(read('routines.json')); Object.assign(all.routines.find((z) => z.id === x.id), y); fs.writeFileSync(path.join(D, 'routines.json'), JSON.stringify(all)) }
    const day = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][new Date().getDay()]
    await api(`/routines/${x.id}`, { schedule: `every 2 weeks on ${day} at 8:00` }, 'PATCH')
    await kit.crash(() => set({ since: new Date(Date.now() - 7 * 864e5).toISOString() }))
    const next = async () => { const y = (await pick('/routines', 'routines')).find((z) => z.id === x.id); return (y?.upcoming || y?.next || []).slice(0, 3).join() }
    const n1 = await next()
    const r = await del(x.path)
    await app('/trash/restore', { ids: [r.kept] })
    ok(n1 && n1 === await next(), 'a routine that runs every two weeks goes on with the weeks it had', [n1, await next()])
    await del(x.path)
  })
  await part('Two ideas you wrote by hand, alike', async () => {
    const before = read('ideas.md')
    const text = '# Ideas\n\n- [ ] Call Dana\n- [ ] Buy milk\n- [ ] Call Dana\n'
    fs.writeFileSync(path.join(D, 'ideas.md'), text)
    const dana = async () => (await pick('/ideas', 'items')).filter((y) => y.text === 'Call Dana')
    const a = await del(`/ideas/${(await dana())[1].id}`)
    await app('/trash/restore', { ids: [a.kept] })
    ok(read('ideas.md') === text, 'one of two ideas alike comes back, where it was', read('ideas.md'))
    const c = await del(`/ideas/${(await dana())[0].id}`), d = await del(`/ideas/${(await dana())[0].id}`)
    await app('/trash/restore', { ids: [c.kept] }); await app('/trash/restore', { ids: [d.kept] })
    ok((await dana()).length === 2, 'and both do, whichever is first', read('ideas.md'))
    fs.writeFileSync(path.join(D, 'ideas.md'), before)
  })
  await part('Many cleared at once', async () => {
    const keys = []
    for (let i = 0; i < 60; i++) keys.push((await app('/needs-you/clear', { id: `made-up-${i}` })).undo)
    const failed = []
    for (const key of keys) { const e = await err(() => app('/undo', { key })); if (e) failed.push(e.text) }
    ok(keys.every(Boolean) && !failed.length, 'sixty cleared at once all come back', failed.length)
    await app('/trash/delete', { all: true })
  })

  await part('Memory notes, with a trash of their own', async () => {
    fs.mkdirSync(path.join(kit.home, 'shop'), { recursive: true })
    const app = asPerson(kit), del = (x) => app(x, null, 'DELETE')
    const p = (await app('/memory/projects/at', { paths: [path.join(kit.home, 'shop')] })).project
      || (await app('/projects', { path: path.join(kit.home, 'shop') }).then(() => app('/memory/projects/at', { paths: [path.join(kit.home, 'shop')] }))).project
    const n = (await app(`/memory/projects/${p.id}/notes`, { type: 'decision', title: 'Ship on Fridays', body: 'We ship on Fridays.' }))
    const id = n.note?.id || n.id
    await del(`/memory/notes/p.${p.id}/${id}`)
    const it = (await bin()).find((x) => x.kind === 'note')
    ok(it?.title === 'Ship on Fridays' && it.of, 'a project\'s memory note you dropped is in Recently Deleted, with its project', it)
    await app('/trash/restore', { ids: [it.id] })
    const notes = JSON.stringify(await app(`/memory/projects/${p.id}`))
    ok(/Ship on Fridays/.test(notes) && !(await bin()).some((x) => x.kind === 'note'), 'and back in its project')
    await del(`/memory/notes/p.${p.id}/${id}`)
    await app('/trash/delete', { ids: [(await bin()).find((x) => x.kind === 'note').id] })
    ok(!(await bin()).some((x) => x.kind === 'note'), 'and gone for good with Delete Now')
  })

  await part('Taken off a list', async () => {
    // -> does it, says what there is now
    const once = async (name, now, gone) => {
      const was = JSON.stringify(await now())
      const r = await gone()
      const out = JSON.stringify(await now())
      const wrong = await err(() => api('/undo', { key: 'made-up' }))
      await app('/undo', { key: r.undo })
      const back = JSON.stringify(await now())
      const again = await err(() => app('/undo', { key: r.undo }))
      ok(r.undo && out !== was && back === was && again?.status === 410 && wrong?.status === 410, `${name}: undone once, by its key, as it was`, [was, out, back, again])
    }
    for (const term of ['Halvorsen', 'Ostrander', 'Vantongeren']) await app('/meetings/memory', { term })
    const terms = async () => (await app('/meetings/memory')).terms.map((x) => [x.id, x.term])
    const mid = (await terms())[1][0]
    await once('a name in memory', terms, () => del(`/meetings/memory/${mid}`))
    for (const d of ['Alpha', 'Beta', 'Gamma']) { fs.mkdirSync(path.join(kit.home, d), { recursive: true }); await app('/places', { path: path.join(kit.home, d) }) }
    const places = async () => JSON.parse(read('places.json') || '{}').places.map((x) => x.id)
    const beta = (await places())[1]
    await once('a place', places, () => del(`/places/${beta}`))
    const syms = async () => (await app('/market/watchlist').catch(async () => ({ symbols: JSON.parse(read('watchlist.json') || '[]') }))).symbols
    const list = await syms().catch(() => null)
    if (list?.length) await once('a stock', syms, () => del(`/market/watchlist/${list[0]}`))
    const own = async () => (await app('/agents/own')).agents.map((x) => x.kind)
    for (const name of ['Made Up', 'Second One']) await app('/agents/own', { ...AGENT, name })
    const kinds = await own()
    if (kinds.length) await once('one of your own agents', own, () => del(`/agents/own/${kinds[0]}`))
    else ok(false, 'one of your own agents: made')
    // (Today, or it's no plan any more.)
    const today = new Date(), day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
    fs.writeFileSync(path.join(D, 'cache', 'todos.json'), JSON.stringify({ plan: { day, which: 'today', at: new Date().toISOString(), items: [], left: 0, open: 0, meetings: 0 } }))
    await once('the day\'s plan', async () => JSON.parse(read('cache/todos.json')).plan || null, () => del('/todos/plan'))
    const closed = [{ id: 'aaaaaaaaaa', kind: 'claude', sessionId: 's-1', cwd: kit.home, label: 'Closed one', closedAt: new Date().toISOString() }, { id: 'bbbbbbbbbb', kind: 'claude', sessionId: 's-2', cwd: kit.home, label: 'Closed two', closedAt: new Date().toISOString() }]
    fs.writeFileSync(path.join(D, 'archive.json'), JSON.stringify(closed))
    await once('a closed agent off the list', async () => [JSON.parse(read('archive.json')).map((x) => x.id), JSON.parse(read('archive-removed.json') || '[]')], () => del('/archive/aaaaaaaaaa'))
  })

  // Files, for an agent whose folder is Bridge AI's own (Chief of Staff's is in it): the rest of it, and
  // never what waits in any of the four.
  await part('Not through Files', async () => {
    const w = await made.board('Kept out'), d = await made.dictation('Kept out too'), i = await made.idea('Kept out as well')
    const at = { boards: (await del(w.path)).kept, dictations: (await del(d.path)).kept, '': (await del(i.path)).kept }
    const said = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', `
      import path from 'node:path'
      const files = await import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'server', 'files.js')).href)})
      const D = ${JSON.stringify(D)}, at = ${JSON.stringify(at)}, out = {}
      const says = (p) => p.then((r) => 'opened ' + JSON.stringify(r).slice(0, 80), (e) => e.message)
      for (const [d, id] of Object.entries(at)) out[d] = [await says(files.listDir(path.join(D, d), '')), await says(files.listDir(path.join(D, d), '.trash/' + id)), await says(files.readFile(path.join(D, d), '.trash/' + id + '/entry.json')), await says(files.listDir(path.join(D, d, '.trash'), id))]
      out.moved = await says(files.rename(D, 'boards', 'Elsewhere'))
      console.log(JSON.stringify(out))
      process.exit(0)`], { env: { ...process.env, BRIDGE_HOME: D, HOME: kit.home }, encoding: 'utf8' }).trim().split('\n').at(-1))
    ok(Object.keys(at).every((k) => /^opened/.test(said[k][0]) && said[k].slice(1).every((x) => /what you deleted/.test(x))) && /holds what you deleted/.test(said.moved) && fs.existsSync(path.join(D, 'boards')), 'Files opens the rest of the folder, never what was deleted in it, and leaves the folder where it is', said)
    await app('/trash/delete', { all: true })
  })

  // (herdr gives its panes' names again; Bridge AI's own are new each time.)
  if (process.platform !== 'win32') await part('A message taken back, and another agent in its place since', async () => {
    let at
    const show = (agent, status, seq) => fs.writeFileSync(path.join(at, 'snap.json'), JSON.stringify({ result: { snapshot: {
      workspaces: [{ workspace_id: 'w1', label: 'work' }], tabs: [{ tab_id: 'w1:t1', workspace_id: 'w1', label: 'One' }], layouts: [],
      panes: [{ pane_id: 'w1:p1', tab_id: 'w1:t1', workspace_id: 'w1', agent, agent_status: status, cwd: '/' }],
      agents: [{ pane_id: 'w1:p1', tab_id: 'w1:t1', workspace_id: 'w1', agent, agent_status: status, cwd: '/', state_change_seq: seq, agent_session: { value: `0b7f3f0e-1111-4222-8333-44445555666${seq}` } }],
    } } }))
    const H = await startKit('undo-rest-herdr', {
      config: { runtime: 'herdr', herdr: { session: 'work' } },
      env: ({ bin: to, home }) => {
        at = path.join(home, '.config', 'herdr', 'sessions', 'work')
        fs.mkdirSync(at, { recursive: true }); fs.writeFileSync(path.join(at, 'herdr.sock'), '')
        show('claude', 'working', 1)
        fs.writeFileSync(path.join(to, 'herdr'), `#!/bin/sh\nd=$(dirname "$HERDR_SOCKET_PATH")\ncase "$1 $2" in\n"--version ") echo "herdr 0.9.5";;\n"api snapshot") cat "$d/snap.json";;\n"session list") echo '{"result":{"sessions":[{"name":"work","running":true}]}}';;\n*) echo '{"result":{}}';;\nesac\n`, { mode: 0o755 })
        return { BRIDGE_RUNTIME: 'herdr', HERDR_BIN: path.join(to, 'herdr') }
      },
    })
    try {
      const P = encodeURIComponent('w1:p1')
      const see = (kind) => until(async () => { const a = (await H.api('/fleet')).agents?.[0]; return a?.kind === kind && a }, 15000)
      const line = async () => ((await H.api('/fleet')).queue?.['w1:p1'] || []).map((x) => x.text)
      await see('claude')
      const q = await H.api(`/agents/${P}/prompt`, { text: 'Only for this one' })
      const id = q.id || q.r?.id
      const one = await H.api(`/agents/${P}/queue/${id}`, null, 'DELETE')
      await H.api('/undo', { key: one.undo })
      const back = await line()
      const two = await H.api(`/agents/${P}/queue/${id}`, null, 'DELETE')
      show('gemini', 'working', 2); const now = await see('gemini')
      const e = await err(() => H.api('/undo', { key: two.undo }))
      ok(now && back.join() === 'Only for this one' && /another one is in its place/.test(e?.text) && !(await line()).length, 'undone for the agent it was for, and not for another one in the same pane since', [back, e, await line()])
    } finally { await H.stop() }
  })

  // ---------- On the page ----------
  const KEY = process.platform === 'darwin' ? 'Meta' : 'Control'
  const note = (p) => p.locator('.undo-note')
  const saidNote = async (p, re, ms = 6000) => !!(await until(async () => re.test(await note(p).innerText().catch(() => '')), ms, 60))
  const noteIn = (p) => until(async () => (await note(p).evaluate((x) => Number(getComputedStyle(x).opacity)).catch(() => 0)) === 1, 3000, 40) // (it fades in)
  const go = (p, id) => p.evaluate((x) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: x } })), id)
  const settingsAt = async (p) => { await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'deleted' } }))); await p.locator('.rd').waitFor({ timeout: 10000 }) }

  await part('On the page', async () => {
    for (const x of await bin()) await app('/trash/delete', { ids: [x.id] })
    const { ctx, p, errors } = await page(b, kit.url, { window: kit.windowSecret, width: 1440, height: 900 })
    let asked = 0
    p.on('dialog', (d) => { asked++; d.accept() })
    await p.locator('.rail-nav-btn').first().waitFor({ timeout: 20000 })
    // A whiteboard, from its card.
    await go(p, 'view:whiteboards')
    const card = p.locator('.wb-card', { hasText: 'Roadmap 2' })
    await card.waitFor({ timeout: 15000 })
    await card.locator('.menu-anchor > button').click()
    await p.locator('.menu button, .ctx-menu button, [role="menuitem"]', { hasText: 'Delete' }).last().click()
    ok(await saidNote(p, /Deleted Roadmap 2\./) && /Undo/.test(await note(p).innerText()) && await until(async () => !(await card.count()), 5000, 50) && !asked, 'a whiteboard: deleted without a question, and the note has Undo', [asked, await note(p).innerText().catch(() => null)])
    await noteIn(p); await shot(p, `${tag}undo-rest-board`)
    await note(p).locator('button').click()
    ok(await saidNote(p, /Roadmap 2 is back\./) && await until(() => card.count(), 5000, 50), 'Undo: it is back among your whiteboards')
    // An idea and a routine, in Today.
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-today', { detail: {} }))).catch(() => {})
    if (!(await p.locator('.idea').first().waitFor({ timeout: 4000 }).then(() => true, () => false))) await p.locator('[aria-label="Today"], button[title^="Today"]').first().click({ timeout: 5000 }).catch(() => {})
    const idea = p.locator('.idea', { hasText: 'One of idea' }), rout = p.locator('.r-row', { hasText: 'One of routine' })
    await idea.waitFor({ timeout: 10000 })
    await idea.hover(); await idea.locator('button[aria-label="Delete"]').click()
    ok(await saidNote(p, /Deleted One of idea\./) && await until(async () => !(await idea.count()), 5000, 50), 'an idea: deleted, with the note')
    await p.locator('button[aria-label="Edit routines"]').click(); await rout.locator('button.danger').click()
    ok(await saidNote(p, /Deleted One of routine\./) && await until(async () => !(await rout.count()), 5000, 50) && !asked, 'a routine: too, and neither asks first', asked)
    await p.locator('body').click({ position: { x: 5, y: 5 } }).catch(() => {})
    await p.keyboard.press(`${KEY}+z`)
    ok(await saidNote(p, /One of routine is back\./) && await until(() => rout.count(), 5000, 50), '⌘Z: the routine is back')
    await p.keyboard.press(`${KEY}+z`)
    ok(await saidNote(p, /One of idea is back\./) && await until(() => idea.count(), 5000, 50), 'and again: the idea')
    await p.keyboard.press(`${KEY}+Shift+z`)
    ok(await saidNote(p, /Deleted One of idea\./) && await until(async () => !(await idea.count()), 5000, 50), '⇧⌘Z: deleted again')
    // In Settings, every kind by its name.
    for (const x of [made.prompt, made.pack, made.pointer, made.reminder]) await del((await x('A long name that goes on about the roadmap, the budget and who does what next')).path)
    for (const [k, t] of [['dictation', 'Call the plumber about the kitchen'], ['board', 'Checkout flow'], ['widget', 'My day']]) await del((await made[k](t)).path)
    // A bot with a Slack app of its own: its tokens go now.
    const own = () => { try { return fs.readdirSync(path.join(D, 'connections')).filter((c) => JSON.parse(read(`connections/${c}/connection.json`) || '{}').bot === 'b1') } catch { return [] } }
    const had = own()
    const x1 = await del('/bots/b1')
    ok(had.length === 1 && !own().length && !/x(app|oxb)-made-up/.test(fs.readFileSync(path.join(D, '.trash', x1.kept, 'entry.json'), 'utf8')), 'a bot with an app of its own, deleted: its connection goes, and its tokens aren\'t kept', [had, own()])
    await settingsAt(p)
    await until(async () => (await p.locator('.rd-row').count()) >= 9, 12000, 100)
    const text = await p.locator('.rd').innerText()
    ok(['Idea', 'Saved prompt', 'Design pack', 'Pointer', 'Reminder', 'Dictation', 'Whiteboard', 'Widget on Home', 'Bot', 'connect it again in its Settings'].every((k) => text.includes(k)), 'Settings › Recently Deleted: each says what it is', text.slice(0, 1200))
    await p.locator('.rd').scrollIntoViewIfNeeded(); await shot(p, `${tag}undo-rest-list`)
    await p.locator('.rd-row', { hasText: 'Checkout flow' }).locator('.btn').click()
    ok(await saidNote(p, /Checkout flow is back\./) && read('boards/Checkout flow.excalidraw'), 'Restore there: the whiteboard is back')
    await p.locator('.rd-row', { hasText: 'Atlas' }).locator('.btn').click()
    ok(await saidNote(p, /Atlas is back, paused\. Connect it again in its Settings, then press Resume\./), 'and the bot: back, paused, and what to do next', await note(p).innerText().catch(() => null))
    ok(JSON.parse(read('bots/b1/bot.json')).paused === true && own().length === 1 && !own().some((c) => read(`connections/${c}/slack.json`)), 'paused, on a connection of its own with no tokens', own())
    await noteIn(p); await shot(p, `${tag}undo-rest-bot`)
    ok(!errors.length, 'no page errors', errors)
    await ctx.close()
    const dark = await page(b, kit.url, { window: kit.windowSecret, mode: 'dark', width: 1440, height: 900 })
    await dark.p.locator('.rail-nav-btn').first().waitFor({ timeout: 20000 })
    await settingsAt(dark.p); await dark.p.locator('.rd-row').first().waitFor({ timeout: 10000 }); await shot(dark.p, `${tag}undo-rest-list-dark`)
    await dark.ctx.close()
    for (const [mode, width] of [['light', 390], ['dark', 390], ['light', 320]]) {
      const x = await page(b, kit.url, { window: kit.windowSecret, phone: true, mode })
      if (width !== 390) await x.p.setViewportSize({ width, height: 700 })
      await sleep(1500)
      await settingsAt(x.p); await x.p.locator('.rd-row').first().waitFor({ timeout: 10000 })
      const f = await phoneFaults(x.p, '.rd'), s = await spills(x.p, '.rd')
      ok(!f.wider && !f.small && !f.past && !f.covered && !s.length, `phone ${width} ${mode}: the list fits, long names too`, [f, s])
      await shot(x.p, `${tag}undo-rest-phone${width}${mode === 'dark' ? '-dark' : ''}`)
      await x.ctx.close()
    }
  })
} catch (e) { ok(false, 'ran to its end', String(e.stack || e).slice(0, 900)) } finally { await b.close?.().catch(() => {}); await kit.stop?.() }
done()
