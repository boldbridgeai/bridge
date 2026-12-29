// A file linked to a meeting by its path (server/index.js mayLink, server/meetings.js linkedFile) is no
// way to what Bridge AI keeps out of. For a browser tab a program made itself, a program with the key and
// the app's own window: Bridge AI's settings, another meeting's transcript and your keys' folder aren't
// linked, however the path is spelled (a link to it, another case, "..", macOS's /System/Volumes/Data);
// a file in your home folder is, and downloads. One linked before this, or made a link to them since,
// isn't downloaded, opened or read for the notes; a copy kept with the meeting is. The same way in
// elsewhere: a Place at your keys' folder, and a picture a document names when it's made a PDF.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib'
import { startKit, checks, until, sleep, rawFetch, ROOT } from '../lib/harness.mjs'

const { ok, done } = checks('link-path')
const kit = await startKit('link-path', { window: true })
const { api, app } = kit
const H = kit.home, D = kit.data
const dirOf = (id) => path.join(D, 'meetings', id)
const metaOf = (id) => JSON.parse(fs.readFileSync(path.join(dirOf(id), 'meeting.json'), 'utf8'))
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: ran to its end`, String(e.stack || e).slice(0, 700)) } }
const meeting = async (title) => {
  const x = await api('/meetings', { title, call: false })
  await api(`/meetings/${x.id}/stop`, {})
  await until(async () => (await api(`/meetings/${x.id}`)).status === 'done', 10000)
  return x.id
}
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

try {
  await api('/setup', { name: 'Tester' })
  // A program with the key makes itself a browser tab.
  const hop = await rawFetch((await api('/browser-link', {})).url, { redirect: 'manual' })
  const cookie = String(hop.headers.get('set-cookie') || '').split(';')[0]
  const send = (fetchAs, headers) => async (p, body, method = body ? 'POST' : 'GET') => {
    const r = await fetchAs(`${kit.url}/api${p}`, { method, headers: { ...headers, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
    const text = await r.text()
    let j = null
    try { j = JSON.parse(text) } catch { /* a file */ }
    return { status: r.status, text: text.slice(0, 3000), j }
  }
  const asApp = async (p, body, method) => { try { const j = await app(p, body, method); return { status: 200, text: JSON.stringify(j), j } } catch (e) { return { status: e.status || 500, text: e.message, j: e.j || null } } }
  const WHO = { 'a browser tab': send(rawFetch, { cookie }), 'a program with the key': send(fetch, {}), "the app's own window": asApp }
  const tab = WHO['a browser tab']

  const secret = path.join(D, 'made-up-settings.json')
  fs.writeFileSync(secret, '{"key":"sk-Quillfeather"}')
  const A = await meeting('Private one')
  fs.appendFileSync(path.join(dirOf(A), 'transcript.jsonl'), `${JSON.stringify({ src: 'you', t0: 1, t1: 4, text: 'The Quillfeather clause.', engine: 'test' })}\n`)
  fs.mkdirSync(path.join(H, '.ssh'), { recursive: true })
  fs.writeFileSync(path.join(H, '.ssh', 'id_made_up'), 'Quillfeather key')
  fs.mkdirSync(path.join(H, 'Work'), { recursive: true })
  fs.writeFileSync(path.join(H, 'Work', 'Brief.md'), 'The brief for Halvorsen Mills.')
  fs.symlinkSync(D, path.join(H, 'Work', 'Shortcut'), 'junction')
  // A Place with both in it: Bridge AI's folder is beside the home folder here.
  const TOP = path.dirname(D), place = (await app('/places', { path: TOP })).place.id
  const inTop = (f) => path.relative(TOP, f).split(path.sep).join('/')
  const upper = path.join(path.dirname(D), path.basename(D).toUpperCase())

  await part('Linking', async () => {
    const kept = [
      secret, path.join(dirOf(A), 'transcript.jsonl'), path.join(H, '.ssh', 'id_made_up'), path.join(H, 'Work', 'Shortcut', path.basename(secret)),
      `${H}/Work/../${path.relative(H, secret).split(path.sep).join('/')}`, `file://${secret}`,
      ...(fs.existsSync(upper) ? [path.join(upper, path.basename(secret))] : []),
      ...(process.platform === 'darwin' ? [path.join('/System/Volumes/Data', fs.realpathSync(secret))] : []),
    ]
    for (const [who, ask] of Object.entries(WHO)) {
      const M = await meeting(`For ${who}`)
      const got = []
      for (const p of kept) {
        const l = await ask(`/meetings/${M}/links`, { path: p })
        const f = l.j?.id ? await ask(`/meetings/${M}/links/${l.j.id}/file`) : null
        if (l.status < 400 || /Quillfeather/.test(f?.text || '')) got.push([p, l.status, f?.text?.slice(0, 60) || null])
      }
      ok(!got.length && !metaOf(M).links?.length, `${who}: nothing in Bridge AI's own folder or your keys' is linked or downloaded (${kept.length} ways)`, got)
      const why = [await ask(`/meetings/${M}/links`, { path: secret }), await ask(`/meetings/${M}/links`, { path: path.join(D, 'not-there.json') })]
      ok(why.every((x) => x.status === 403 && /Bridge AI's own folder/.test(x.text)), 'and it says why, the same whether the file is there or not', why)
      const l = await ask(`/meetings/${M}/links`, { path: path.join(H, 'Work', 'Brief.md') })
      const f = l.j?.id ? await send(fetch, {})(`/meetings/${M}/links/${l.j.id}/file`) : null
      ok(l.status === 200 && /Halvorsen/.test(f?.text || ''), 'a file in the home folder still is, and downloads', [l, f])
    }
    const [seen, not] = [await tab(`/agents/home/file?path=${encodeURIComponent('Work/Brief.md')}`), await tab(`/agents/${encodeURIComponent(`place:${place}`)}/file?path=${encodeURIComponent(inTop(secret))}`)] // private-ok: a route's own path, not a home folder
    ok(/Halvorsen/.test(seen.text) && not.status >= 400 && !/Quillfeather/.test(not.text), 'the same ones Files opens, and keeps out of, for that tab', [seen, not])
  })

  await part('Linked already', async () => {
    const M = await meeting('Linked before')
    const later = path.join(H, 'Work', 'Later.json')
    fs.writeFileSync(later, 'Halvorsen Mills, nothing else')
    const was = (await app(`/meetings/${M}/links`, { path: later })).id
    fs.rmSync(later); fs.symlinkSync(secret, later)
    // (As a Bridge AI from before this wrote it.)
    const old = { id: 'old1', kind: 'file', path: path.join(dirOf(A), 'transcript.jsonl'), name: 'Notes.txt', size: 10, from: 'you', addedAt: new Date().toISOString() }
    const words = path.join(D, 'Words.txt')
    fs.writeFileSync(words, 'They met Quillfeather Ostrander and Quillfeather Ostrander again. We told Quillfeather so.')
    const old2 = { ...old, id: 'old2', path: words, name: 'Words.txt' }
    await until(async () => { fs.writeFileSync(path.join(dirOf(M), 'meeting.json'), JSON.stringify({ ...metaOf(M), links: [...metaOf(M).links.filter((x) => !/^old/.test(x.id)), old, old2] })); await sleep(250); return metaOf(M).links.length === 3 }, 8000)
    const got = []
    for (const id of [was, 'old1', 'old2']) for (const [who, ask] of Object.entries(WHO)) { const r = await ask(`/meetings/${M}/links/${id}/file`); if (r.status < 400 || /Quillfeather/.test(r.text)) got.push([who, id, r.status]) }
    ok(!got.length, 'one linked before this, or made a link to one since, isn\'t downloaded by anyone', got)
    const open = await asApp(`/meetings/${M}/links/old1/open`, {})
    ok(open.status >= 400 && /Bridge AI's own folder/.test(open.text), 'nor opened from the meeting', open)
    // A copy kept with the meeting: read for its names, as a file it's linked to is. (Adding it reads them all again.)
    const put = await fetch(`${kit.url}/api/meetings/${M}/files?name=Brief.txt`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: 'They met Marisol Vantongeren and Marisol Vantongeren again. We told Marisol so.' }).then((r) => r.json())
    ok(await until(() => /Vantongeren/.test(metaOf(M).fileTerms || ''), 6000, 100) && !/Quillfeather|Ostrander/.test(metaOf(M).fileTerms), 'nor read for the notes, while a copy kept with the meeting is', metaOf(M).fileTerms)
    const mine = await tab(`/meetings/${M}/links/${put.id}/file`)
    ok(mine.status === 200 && /Vantongeren/.test(mine.text), 'and that copy downloads', mine)
  })

  await part('The same way in elsewhere', async () => {
    const places = [await tab('/places', { path: path.join(H, '.ssh') }), await tab('/places', { path: D })]
    ok(places.every((x) => x.status >= 400 && /your keys/.test(x.text)), "a Place can't be your keys' folder either", places)
    // A document in a folder with Bridge AI's in it, naming a picture there.
    fs.writeFileSync(path.join(D, 'shot.png'), PNG)
    fs.writeFileSync(path.join(TOP, 'mine.png'), PNG)
    const images = async (name, src) => {
      fs.writeFileSync(path.join(TOP, `${name}.md`), `# ${name}\n\n![one](${src})\n`)
      const r = await api('/tools/run', { tool: 'md-to-pdf', inputs: [{ root: `place:${place}`, path: `${name}.md` }], opts: {}, door: 'page', wait: 30000 })
      const doc = await PDFDocument.load(fs.readFileSync(path.join(TOP, `${name}.pdf`)))
      return { state: r.state, n: [...doc.context.enumerateIndirectObjects()].filter(([, o]) => o instanceof PDFRawStream && o.dict.lookup(PDFName.of('Subtype')) === PDFName.of('Image')).length }
    }
    const [own, kept] = [await images('Mine', 'mine.png'), await images('Theirs', inTop(path.join(D, 'shot.png')))]
    ok(own.n >= 1 && kept.n === 0, "a document made a PDF takes in its own pictures, never one from Bridge AI's folder", [own, kept])
    // From a phone, by path: only what came with an email.
    const mail = path.join(H, 'Library', 'Mail', 'V10', 'A', 'INBOX.mbox')
    fs.mkdirSync(path.join(mail, 'Attachments', '1', '2'), { recursive: true })
    fs.writeFileSync(path.join(mail, 'Attachments', '1', '2', 'Deck.txt'), 'A deck')
    fs.writeFileSync(path.join(mail, '1.emlx'), 'A message')
    const js = `const m = await import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'server', 'meetings.js')).href)}); console.log(JSON.stringify(process.argv.slice(1).map((f) => m.mailFile(f)))); process.exit(0)`
    const said = execFileSync(process.execPath, ['--input-type=module', '-e', js, path.join(mail, 'Attachments', '1', '2', 'Deck.txt'), path.join(mail, '1.emlx')], { encoding: 'utf8', env: { ...process.env, HOME: H, BRIDGE_HOME: path.join(H, 'spare'), NODE_OPTIONS: '' } }).trim().split('\n').pop()
    ok(said === '[true,false]', "a phone links an email's attachment by its path, not the emails themselves", said)
  })
} catch (e) { ok(false, 'ran to its end', String(e.stack || e).slice(0, 900)) } finally { await kit.stop?.() }
done()
