// What a phone sends a computer from another app's share sheet (src/share sends it; server/
// transfers.js takes it in), checked on the computer, with no browser: a Bridge AI on a relay
// (stand-ins/relay.mjs), and a phone paired through it, spoken for here (lib/linkclient.mjs) as the
// phone page sends: the copy started, its pieces with their SHA-256, the file checked, then done.
//   The Inbox: Bridge AI Inbox in the home folder, made the first time, offered among where a copy
//   can go; a file lands there whole, and one with the same name again lands beside it ("name 2"),
//   the first one untouched.
//   Names made safe: a name that climbs out (../../.ssh/authorized_keys) lands in the Inbox under a
//   name with no folder in it; a hidden one (.zshrc) isn't hidden; a right-to-left mark that hides a
//   program's kind is gone; Windows' own names (CON) and a dot at the end are changed.
//   Nothing that runs: a script lands with no permission to run, and on a Mac marked as from
//   elsewhere (com.apple.quarantine), as a download is. Nothing is opened.
//   Limits: a file over 2 GB from a phone is turned away before anything is written, saying so.
//   Only your own devices: a device this computer doesn't have (removed, or never paired) is turned
//   away, saying to pair it; a folder the phone isn't allowed into (the home folder itself) too.
//   Through another of your computers: a file a phone of its sends through it (it says so) is made
//   safe and marked the same way; that computer's own copies keep their names. A phone sends files,
//   never a folder (its names would be taken as they came). A link to nothing in the Inbox, with the
//   name a file comes with, is stepped round ("name 2"), never waited on for ever.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { startKit, startRelay, checks, until, IS_MAC, IS_WIN, sleep } from '../lib/harness.mjs'
import { linkAs } from '../lib/linkclient.mjs'

const { ok, done } = checks('share-receive')
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex')
let kit = null
let relay = null
let phone = null
try {
  relay = await startRelay('share-receive')
  kit = await startKit('share-receive', { env: ({ data }) => { fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(relay.relayFile)); return {} } })
  await kit.api('/setup', { name: 'Tester' })
  ok(!!(await until(async () => (await kit.api('/relay')).online, 20000)), 'Bridge AI is connected to its relay')
  phone = await linkAs(relay.url, { code: (await kit.api('/relay/pair', {})).pairing.code, name: 'Phone', about: { name: 'Phone' } })
  await until(() => kit.api(`/relay/devices/${phone.deviceId}/keep`, {}).then(() => true, () => false), 10000, 100)
  const INBOX = path.join(kit.home, 'Bridge AI Inbox')
  const before = fs.readdirSync(kit.home).sort()

  // A file, sent from the phone as the share sheet sends it.
  const send = async (name, bytes, to = { where: 'inbox' }, size = bytes.length) => {
    const b = await phone.request('POST', '/api/transfers/in', { key: `share-${Math.random().toString(36).slice(2)}`, name, files: [{ size }], to })
    if (b.status !== 200) return { refused: b.json?.error || b.error || `HTTP ${b.status}`, status: b.status, code: b.json?.code || null }
    const id = b.json.id
    const p = await phone.request('PUT', `/api/transfers/in/${id}/0?at=0`, bytes, [['content-type', 'application/octet-stream'], ['x-sha256', sha(bytes)]])
    if (p.status !== 200) return { refused: p.json?.error, status: p.status }
    await phone.request('POST', `/api/transfers/in/${id}/0/done`, { sha256: sha(bytes) })
    const f = await phone.request('POST', `/api/transfers/in/${id}/done`, {})
    return f.status === 200 ? f.json : { refused: f.json?.error, status: f.status }
  }

  // ---------- the Inbox ----------
  const plan = await phone.request('GET', '/api/transfers/plan')
  ok(plan.status === 200 && plan.json?.destinations?.inbox?.path === '~/Bridge AI Inbox', 'where a copy can go, as the phone asks: Bridge AI Inbox, in the home folder', plan.json?.destinations)
  ok(!fs.existsSync(INBOX), 'not made until something goes there')
  const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), crypto.randomBytes(300 * 1024)])
  const r1 = await send('Receipt.pdf', pdf)
  ok(r1.where === 'Bridge AI Inbox' && r1.path === '~/Bridge AI Inbox/Receipt.pdf' && r1.checked === 'sha256', 'a file from the phone lands in the Inbox, checked against its SHA-256', r1)
  ok(fs.existsSync(path.join(INBOX, 'Receipt.pdf')) && fs.readFileSync(path.join(INBOX, 'Receipt.pdf')).equals(pdf), 'whole, byte for byte')
  const again = Buffer.from('%PDF-1.4\nanother one\n')
  const r2 = await send('Receipt.pdf', again)
  ok(r2.name === 'Receipt 2.pdf' && r2.renamed && fs.readFileSync(path.join(INBOX, 'Receipt.pdf')).equals(pdf) && fs.readFileSync(path.join(INBOX, 'Receipt 2.pdf')).equals(again), 'the same name again lands beside it ("Receipt 2.pdf"); the first is never replaced', r2)

  // ---------- names made safe ----------
  const r3 = await send('../../.ssh/authorized_keys', Buffer.from('ssh-ed25519 AAAA nobody\n'))
  ok(!!r3.name && !/[\\/]/.test(r3.name) && !r3.name.startsWith('.') && fs.existsSync(path.join(INBOX, r3.name)) && !fs.existsSync(path.join(kit.home, '.ssh')), 'a name that climbs out (../../.ssh/authorized_keys) lands in the Inbox, under a name with no folder in it, and nothing is made outside it', r3)
  const r4 = await send('.zshrc', Buffer.from('echo hi\n'))
  ok(r4.name === 'zshrc' && fs.existsSync(path.join(INBOX, 'zshrc')), 'a hidden name (.zshrc) isn\'t hidden', r4)
  const r5 = await send('invoice‮fdp.exe', Buffer.from('MZ'))
  ok(r5.name === 'invoicefdp.exe', 'a right-to-left mark hiding a program\'s kind ("invoiceexe.pdf" as it showed) is taken out, so it\'s named as what it is', r5)
  const r6 = await send('CON.txt', Buffer.from('x'))
  const r7 = await send('notes. ', Buffer.from('y'))
  ok(r6.name === '_CON.txt' && r7.name === 'notes', 'Windows\' own names (CON) and a dot or space at the end are changed', { con: r6.name, dot: r7.name })
  const r8 = await send('a\u0000b<c>|d.txt', Buffer.from('z'))
  ok(r8.name === 'a-b-c-d.txt', 'characters a name can\'t have everywhere are changed', r8)

  // ---------- nothing that runs ----------
  const r9 = await send('run.sh', Buffer.from('#!/bin/sh\necho ran\n'))
  const st = fs.statSync(path.join(INBOX, r9.name))
  if (!IS_WIN) ok((st.mode & 0o111) === 0, 'a script lands with no permission to run', (st.mode & 0o777).toString(8))
  if (IS_MAC) {
    const q = spawnSync('xattr', ['-p', 'com.apple.quarantine', path.join(INBOX, r9.name)], { encoding: 'utf8' })
    ok(q.status === 0 && /Bridge AI/.test(q.stdout), 'and on a Mac it\'s marked as from elsewhere (com.apple.quarantine), as a download is: Gatekeeper asks before it runs', q.stdout || q.stderr)
  }
  ok(!fs.readdirSync(INBOX).some((n) => n.endsWith('.part')), 'nothing half-sent is left there')

  // ---------- limits ----------
  const big = await send('Video.mov', Buffer.alloc(0), { where: 'inbox' }, 2 * 1024 * 1024 * 1024 + 1)
  ok(big.status === 413 && big.code === 'tooBig' && /Video\.mov is 2\.0 GB: a file from a phone can be 2\.0 GB at most/.test(big.refused || ''), 'a file over 2 GB from a phone is turned away before anything is written, saying so', big)
  ok(!fs.readdirSync(INBOX).some((n) => /Video/.test(n)), 'and nothing of it is there')

  // ---------- through another of your computers ----------
  // Another of your computers, paired here (as one links: its kind said sealed), passing on what a
  // phone of its sends through it (machines.js forHeaders), and copying something of its own.
  const laptop = await linkAs(relay.url, { code: (await kit.api('/relay/pair', {})).pairing.code, name: 'Laptop', about: { name: 'Laptop', kind: 'computer' } })
  await kit.api(`/relay/devices/${laptop.deviceId}/keep`, {})
  const forPhone = [['x-bridge-for', '1'], ['x-bridge-for-id', 'pixel-1'], ['x-bridge-for-name', 'Pixel'], ['x-bridge-for-kind', 'phone']]
  const viaLaptop = async (name, bytes, h = []) => {
    const b = await laptop.request('POST', '/api/transfers/in', { key: `via-${Math.random().toString(36).slice(2)}`, name, files: [{ size: bytes.length }], to: { where: 'inbox' } }, [['content-type', 'application/json'], ...h])
    if (b.status !== 200) return { refused: b.json?.error || `HTTP ${b.status}` }
    await laptop.request('PUT', `/api/transfers/in/${b.json.id}/0?at=0`, bytes, [['content-type', 'application/octet-stream'], ['x-sha256', sha(bytes)], ...h])
    await laptop.request('POST', `/api/transfers/in/${b.json.id}/0/done`, { sha256: sha(bytes) }, [['content-type', 'application/json'], ...h])
    return (await laptop.request('POST', `/api/transfers/in/${b.json.id}/done`, {}, [['content-type', 'application/json'], ...h])).json
  }
  const v1 = await viaLaptop('bill\u202Efdp.command', Buffer.from('#!/bin/sh\necho ran\n'), forPhone)
  ok(v1?.name === 'billfdp.command', 'a file a phone sends through another of your computers is made safe as a phone\'s is (the right-to-left mark taken out)', v1)
  if (IS_MAC) {
    const q = spawnSync('xattr', ['-p', 'com.apple.quarantine', path.join(INBOX, v1.name)], { encoding: 'utf8' })
    ok(q.status === 0 && /Bridge AI/.test(q.stdout), 'and marked as from elsewhere, as a phone\'s is', q.stdout || q.stderr)
  }
  const v2 = await viaLaptop('.zshrc', Buffer.from('x'), forPhone)
  ok(/^zshrc( \d+)?$/.test(v2?.name || ''), 'nor is a hidden name kept, through another computer', v2)
  const v3 = await viaLaptop('.editorconfig', Buffer.from('root = true\n'))
  ok(v3?.name === '.editorconfig', 'a copy of that computer\'s own keeps its name, as it did', v3)
  laptop.close()
  const folder = await phone.request('POST', '/api/transfers/in', { key: 'folder-1', name: '\u202Etxt.app', dir: true, files: [{ rel: '.hidden/run.command', size: 2 }], dirs: ['.hidden'], to: { where: 'inbox' } })
  ok(folder.status === 400 && /one file at a time/.test(folder.json?.error || '') && !fs.readdirSync(INBOX).some((n) => n.includes('txt.app')), 'a phone can\'t send a folder (whose names would be taken as they came): it\'s said, and nothing is made', { status: folder.status, json: folder.json })
  const r10 = await send('Re\u2028port\u3164\ufe0f.pdf', Buffer.from('%PDF-1.4\n'))
  ok(r10.name === 'Report.pdf', 'what shows as nothing (a line separator, a Hangul filler, a variation selector) is taken out of a name', r10)
  // A link to nothing where a file's name would go: the file lands beside it, at once.
  fs.symlinkSync(path.join(kit.home, 'nowhere', 'gone.txt'), path.join(INBOX, 'Notes.txt'))
  const t0 = Date.now()
  const r11 = await Promise.race([send('Notes.txt', Buffer.from('notes\n')).catch((e) => ({ refused: e.message })), sleep(8000).then(() => ({ refused: 'no answer in 8 s' }))])
  ok(r11.name === 'Notes 2.txt' && fs.lstatSync(path.join(INBOX, 'Notes.txt')).isSymbolicLink() && Date.now() - t0 < 8000, 'a link to nothing with that name in the Inbox is stepped round ("Notes 2.txt"), never waited on for ever, and left as it was', r11)

  // ---------- only your own devices ----------
  // A device this computer doesn't have, as the relay would name it (here with the key, as only the
  // relay's own requests have it).
  const stranger = await fetch(`${kit.url}/api/transfers/in`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-bridge-relay': 'd-not-paired' }, body: JSON.stringify({ key: 'x1', name: 'a.txt', files: [{ size: 1 }], to: { where: 'inbox' } }) })
  const sj = await stranger.json().catch(() => ({}))
  ok(stranger.status === 403 && sj.code === 'notPaired' && /isn't paired with/.test(sj.error || ''), 'a device this computer doesn\'t have is turned away, saying to pair it again', { status: stranger.status, sj })
  const home = await send('in-home.txt', Buffer.from('h'), { where: 'pane', pane: 'home', dir: '' })
  ok(!!home.refused && !fs.existsSync(path.join(kit.home, 'in-home.txt')), 'the phone can\'t put a file in a folder it isn\'t allowed into (the home folder itself)', home)
  // Removed on the computer: the phone's link goes, and it sends nothing more.
  await kit.api(`/relay/devices/${phone.deviceId}`, null, 'DELETE')
  await sleep(500)
  const after = await Promise.race([send('late.txt', Buffer.from('l')).catch((e) => ({ refused: e.message })), sleep(8000).then(() => ({ refused: 'no answer' }))])
  ok(!!after.refused && !fs.existsSync(path.join(INBOX, 'late.txt')), 'a phone removed on the computer sends nothing more', after)
  ok(fs.readdirSync(kit.home).filter((n) => !before.includes(n)).join() === 'Bridge AI Inbox', 'and nothing but the Inbox was made in the home folder', fs.readdirSync(kit.home))
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  if (kit) console.log(kit.log().slice(-2000))
} finally {
  try { phone?.close() } catch { /* closed */ }
  kit?.stop()
  relay?.stop()
  await sleep(100)
}
process.exit(done().fail ? 1 : 0)
