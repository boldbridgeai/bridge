// This computer's clipboard, for Pass It (passit.js): read when you pass what you copied (or a phone
// of yours asks for it, or Copy Here, Paste There is on), written when something arrives. Never past
// a password manager's marks (shared/passit.js withheld): what's marked is never read, only its marks.
//   Mac: native/bridgeclip (scripts/calltap.js), which also says whether macOS asks before it reads
//     (macOS 15.4 and later): when nobody here clicked for it, it isn't read where macOS would ask.
//   Windows: PowerShell, with .NET's clipboard (STA), its formats looked at first.
//   Linux: wl-paste and wl-copy (Wayland), else xclip (X11), when they're there.
// Elsewhere (Docker, or none of those), it can't, and says so: the box in Pass It takes what you
// paste instead.
//
// Tests never reach your clipboard: BRIDGE_CLIPBOARD_BOARD names a Mac pasteboard of its own for
// bridgeclip (BRIDGE_CLIP: one the test built), and BRIDGE_TEST_CLIPBOARD a JSON file that stands in for any system's clipboard (its
// types or formats as that system names them: shared/passit.js). With neither, a test's server
// (BRIDGE_FIX_DRYRUN) has no clipboard at all.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, execFile, execFileSync } from 'node:child_process'
import { ROOT, IS_MAC, IS_WIN } from './paths.js'
import { withheld, WITHHELD_WORDS, kindOfText, FILE_MAX, TEXT_MAX, OWN_MARK, LINUX_HINT, WIN_EXCLUDE, WIN_HISTORY } from '../shared/passit.js'

const TESTS = !!process.env.BRIDGE_FIX_DRYRUN
const STAND_IN = process.env.BRIDGE_TEST_CLIPBOARD || ''
const BOARD = process.env.BRIDGE_CLIPBOARD_BOARD || ''
const DOCKER = !!process.env.BRIDGE_DOCKER || fs.existsSync('/.dockerenv')
export const OS = STAND_IN ? (readStandIn().os || 'mac') : IS_MAC ? 'mac' : IS_WIN ? 'windows' : 'linux'

function readStandIn() { try { return JSON.parse(fs.readFileSync(STAND_IN, 'utf8')) } catch { return {} } }
// (A test's own build of it, BRIDGE_CLIP, with a board of its own.)
const clipBin = () => { const f = (TESTS && BOARD && process.env.BRIDGE_CLIP) || path.join(ROOT, 'native', 'bin', 'bridgeclip'); return IS_MAC && fs.existsSync(f) ? f : null }
const onPath = (name) => (process.env.PATH || '').split(path.delimiter).some((d) => { try { return fs.statSync(path.join(d, name)).isFile() } catch { return false } })
const linuxTool = () => (process.env.WAYLAND_DISPLAY && onPath('wl-paste') && onPath('wl-copy') ? 'wl' : process.env.DISPLAY && onPath('xclip') ? 'xclip' : null)

// What this computer can do with its clipboard: read (pass what you copied), write (what arrives goes
// on it) and watch (Copy Here, Paste There: only on a Mac for now). why: what stops it, in a sentence.
export function can() {
  if (STAND_IN) return { read: true, write: true, watch: OS === 'mac', os: OS }
  if (TESTS && !BOARD) return { read: false, write: false, watch: false, os: OS, why: 'No clipboard in a test.' }
  if (DOCKER) return { read: false, write: false, watch: false, os: OS, why: 'Bridge AI in Docker has no clipboard of this computer\'s to read.' }
  if (IS_MAC) return clipBin() ? { read: true, write: true, watch: true, os: OS } : { read: false, write: false, watch: false, os: OS, why: 'This copy of Bridge AI was built without its clipboard helper (it needs Xcode\'s command line tools).' }
  if (IS_WIN) return { read: true, write: true, watch: false, os: OS }
  const tool = linuxTool()
  return tool ? { read: true, write: true, watch: false, os: OS } : { read: false, write: false, watch: false, os: OS, why: 'Install wl-clipboard (Wayland) or xclip (X11) so Bridge AI can read and write this computer\'s clipboard.' }
}

const run = (bin, args, { input = null, timeout = 15000, env = {} } = {}) => new Promise((resolve, reject) => {
  const p = execFile(bin, args, { timeout, maxBuffer: TEXT_MAX * 4 + 1024 * 1024, encoding: 'buffer', windowsHide: true, env: { ...process.env, ...env } }, (err, stdout, stderr) => {
    if (err) return reject(new Error(String(stderr || '').trim().split('\n')[0] || err.message))
    resolve(stdout)
  })
  if (input != null) { p.stdin.end(input) } else p.stdin?.end()
})
const board = () => (BOARD ? ['--board', BOARD] : [])

// What's on the clipboard, as Pass It takes it:
//   { kind: 'text' | 'link', text }, { kind: 'image', path, type, size } (a file of its own in dir,
//   which the caller takes), { kind: 'file', path, name, size } (one of yours, read where it is),
//   { empty: true }, { withheld: 'concealed' | …, said } (a password manager's: nothing of it read),
//   { own: true, … } (it came from one of your devices), { ask: true } (macOS would ask first, and
//   nobody here clicked), { denied: true }, { tooBig: bytes }, or { unavailable: why }.
// asked: nobody at this computer clicked for it (a phone asked for it, or Copy Here, Paste There).
export async function read({ asked = false, dir = os.tmpdir() } = {}) {
  const c = can()
  if (!c.read) return { unavailable: c.why }
  let raw
  try { raw = STAND_IN ? fromStandIn() : OS === 'mac' ? await fromMac({ asked, dir }) : OS === 'windows' ? await fromWindows(dir) : await fromLinux(dir) } catch (e) { return { unavailable: `The clipboard couldn't be read: ${e.message}` } }
  return settle(raw)
}

// The same check for every system: its marks first (shared/passit.js), then what it holds.
function settle(raw) {
  if (!raw) return { empty: true }
  if (raw.ask) return { ask: true }
  if (raw.denied) return { denied: true }
  const why = raw.withheld || withheld(raw)
  if (why) { if (raw.image) fs.rm(raw.image, { force: true }, () => {}); return { withheld: why, said: WITHHELD_WORDS[why] } }
  const own = !!raw.own
  if (raw.tooBig) return { tooBig: raw.tooBig, own }
  if (Array.isArray(raw.files) && raw.files.length) {
    const p = String(raw.files[0])
    let size = 0
    try { const st = fs.statSync(p); if (!st.isFile()) return { folder: true, own }; size = st.size } catch { return { empty: true } }
    return { kind: 'file', path: p, name: path.basename(p), size, more: raw.files.length - 1, own }
  }
  if (raw.image) { let size = 0; try { size = fs.statSync(raw.image).size } catch { return { empty: true } } return { kind: 'image', path: raw.image, type: raw.type || 'image/png', size, own } }
  const text = typeof raw.text === 'string' ? raw.text : ''
  if (!text.trim()) return { empty: true }
  if (Buffer.byteLength(text) > TEXT_MAX) return { tooBig: Buffer.byteLength(text), own }
  return { kind: raw.kind === 'link' || kindOfText(text) === 'link' ? 'link' : 'text', text, own }
}

function fromStandIn() {
  const s = readStandIn()
  if (s.ask) return { ask: true }
  return { os: s.os || 'mac', types: s.types || [], history: s.history ?? null, sensitive: s.sensitive ?? null, hint: s.hint ?? null, own: (s.types || []).includes(OWN_MARK), text: s.text, kind: s.kind, image: s.image || null, type: s.type || null, files: s.files || null, tooBig: s.tooBig || null }
}

async function fromMac({ asked, dir }) {
  const out = JSON.parse((await run(clipBin(), ['read', ...board(), '--out', dir, '--max', String(Math.max(FILE_MAX, TEXT_MAX)), ...(asked ? ['--asked'] : [])])).toString('utf8'))
  if (asked && (out.access === 'ask' || out.access === 'default') && !out.types) return { ask: true }
  if (out.access === 'deny' && !out.types) return { denied: true }
  if (out.kind === 'empty' || out.kind === 'other') return null
  return { os: 'mac', ...out }
}

// Windows: the formats first; nothing more is read when they say a password manager's, and a picture
// is saved as PNG to dir. (The marks are looked at here as well as by settle: never read past them.)
const WIN_SCRIPT = (dir) => `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$o = @{ os = 'windows'; types = @(); history = $null }
$d = [System.Windows.Forms.Clipboard]::GetDataObject()
if ($d) {
  $o.types = @($d.GetFormats($false))
  if ($o.types -contains 'CanIncludeInClipboardHistory') { $s = $d.GetData('CanIncludeInClipboardHistory'); if ($s -is [System.IO.MemoryStream]) { $b = $s.ToArray(); if ($b.Length -ge 4) { $o.history = [BitConverter]::ToInt32($b, 0) } } }
  $marked = ($o.types -contains 'ExcludeClipboardContentFromMonitorProcessing') -or ($o.history -eq 0)
  if (-not $marked) {
    $o.own = $o.types -contains '${OWN_MARK}'
    if ([System.Windows.Forms.Clipboard]::ContainsFileDropList()) { $o.files = @([System.Windows.Forms.Clipboard]::GetFileDropList()) }
    elseif ([System.Windows.Forms.Clipboard]::ContainsImage()) { $p = Join-Path '${dir.replace(/'/g, "''")}' ('clip-' + [guid]::NewGuid().ToString('N').Substring(0, 8) + '.png'); [System.Windows.Forms.Clipboard]::GetImage().Save($p, [System.Drawing.Imaging.ImageFormat]::Png); $o.image = $p; $o.type = 'image/png' }
    elseif ([System.Windows.Forms.Clipboard]::ContainsText()) { $o.text = [System.Windows.Forms.Clipboard]::GetText() }
  }
}
$o | ConvertTo-Json -Compress -Depth 3
`
const ps = (script) => ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')]
async function fromWindows(dir) {
  const out = JSON.parse((await run('powershell.exe', ps(WIN_SCRIPT(dir)))).toString('utf8').replace(/^﻿/, ''))
  return out.text == null && !out.image && !out.files ? (withheld(out) ? out : null) : out
}

// Linux: its types first (KeePassXC's hint), then text or a picture.
async function fromLinux(dir) {
  const tool = linuxTool()
  const list = tool === 'wl' ? ['wl-paste', ['--list-types']] : ['xclip', ['-selection', 'clipboard', '-o', '-t', 'TARGETS']]
  const types = (await run(...list).catch(() => Buffer.from(''))).toString('utf8').split('\n').map((x) => x.trim()).filter(Boolean)
  if (!types.length) return null
  const get = (type) => (tool === 'wl' ? run('wl-paste', ['--no-newline', '--type', type]) : run('xclip', ['-selection', 'clipboard', '-o', '-t', type]))
  if (types.includes(LINUX_HINT)) return { os: 'linux', types, hint: (await get(LINUX_HINT).catch(() => Buffer.from(''))).toString('utf8') || null }
  const raw = { os: 'linux', types, own: types.includes(OWN_MARK) }
  const pic = ['image/png', 'image/jpeg'].find((x) => types.includes(x))
  if (pic) {
    const p = path.join(dir, `clip-${Math.random().toString(36).slice(2, 10)}.${pic === 'image/png' ? 'png' : 'jpg'}`)
    const data = await get(pic)
    if (data.length > FILE_MAX) return { ...raw, tooBig: data.length }
    fs.writeFileSync(p, data, { mode: 0o600 })
    return { ...raw, image: p, type: pic }
  }
  if (types.includes('text/uri-list') && !types.some((x) => /^text\/plain/.test(x))) {
    const files = (await get('text/uri-list')).toString('utf8').split(/\r?\n/).filter((x) => x.startsWith('file://')).map((x) => decodeURIComponent(new URL(x).pathname))
    if (files.length) return { ...raw, files }
  }
  const textType = types.find((x) => /^text\/plain;charset=utf-8$/i.test(x)) || types.find((x) => x === 'UTF8_STRING') || types.find((x) => /^text\/plain/.test(x))
  return textType ? { ...raw, text: (await get(textType)).toString('utf8') } : null
}

// What arrived, put on the clipboard, marked as Bridge AI's (OWN_MARK) so Copy Here, Paste There never
// sends it on. item: { kind, text } or { kind: 'image', path, type } or { kind: 'file', path }.
export async function write(item) {
  const c = can()
  if (!c.write) throw new Error(c.why)
  if (STAND_IN) {
    const was = readStandIn()
    const next = { os: was.os || 'mac', count: (Number(was.count) || 0) + 1, types: [OWN_MARK], kind: item.kind, ...(item.kind === 'image' ? { image: item.path, type: item.type } : item.kind === 'file' ? { files: [item.path] } : { text: item.text }) }
    fs.writeFileSync(STAND_IN, JSON.stringify(next))
    return
  }
  if (OS === 'mac') {
    const body = item.kind === 'image' ? { image: item.path, type: item.type } : item.kind === 'file' ? { file: item.path } : item.kind === 'link' ? { url: item.text } : { text: item.text }
    await run(clipBin(), ['write', ...board()], { input: JSON.stringify({ ...body, own: true }) })
    return
  }
  if (OS === 'windows') {
    const q = (s) => `'${String(s).replace(/'/g, "''")}'`
    const put = item.kind === 'image' ? `$d.SetImage([System.Drawing.Image]::FromFile(${q(item.path)}))`
      : item.kind === 'file' ? `$f = New-Object System.Collections.Specialized.StringCollection; [void]$f.Add(${q(item.path)}); $d.SetFileDropList($f)`
      : `$d.SetText([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(item.text).toString('base64')}')))`
    await run('powershell.exe', ps(`$ErrorActionPreference = 'Stop'\nAdd-Type -AssemblyName System.Windows.Forms\nAdd-Type -AssemblyName System.Drawing\n$d = New-Object System.Windows.Forms.DataObject\n${put}\n$d.SetData('${OWN_MARK}', (New-Object System.IO.MemoryStream))\n[System.Windows.Forms.Clipboard]::SetDataObject($d, $true)`))
    return
  }
  const tool = linuxTool()
  const data = item.kind === 'image' ? fs.readFileSync(item.path) : Buffer.from(item.kind === 'file' ? `file://${encodeURI(item.path)}\n` : item.text)
  const type = item.kind === 'image' ? item.type : item.kind === 'file' ? 'text/uri-list' : 'text/plain;charset=utf-8'
  await run(tool === 'wl' ? 'wl-copy' : 'xclip', tool === 'wl' ? ['--type', type] : ['-selection', 'clipboard', '-t', type, '-i'], { input: data })
}

// ---------- A password, as a password manager copies one ----------
// Password Generator's Copy in this computer's own window (POST /api/tools/password/copy): on the
// clipboard with the marks clipboard history and clipboard tools leave alone (shared/passit.js:
// macOS's Concealed type; Windows' ExcludeClipboardContentFromMonitorProcessing, and
// CanIncludeInClipboardHistory and CanUploadToCloudClipboard at 0), so Pass It never passes it either;
// on a Mac kept to this Mac (not Universal Clipboard: bridgeclip's "concealed"). After `clears`
// seconds it's taken off again, unless something else was copied since. Linux's tools can't mark
// what they copy, and Docker has no clipboard: { unavailable } (the window copies it as it can).
export const SECRET_CLEARS = 90
let secret = null // the one copied last: { count (a Mac's change count) | text, timer }
const secretMs = () => (TESTS && Number(process.env.BRIDGE_TEST_SECRET_MS)) || SECRET_CLEARS * 1000
// Windows: the password goes to PowerShell on its stdin, as base64, never in its command line, which
// other programs here can read and Windows can keep (process auditing, and PowerShell's own log of a
// script block that uses Add-Type).
const WIN_TEXT = '$t = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()))'
const WIN_SECRET = `$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
${WIN_TEXT}
$d = New-Object System.Windows.Forms.DataObject
$d.SetText($t)
$d.SetData('${WIN_EXCLUDE}', (New-Object System.IO.MemoryStream))
foreach ($f in @('${WIN_HISTORY}', 'CanUploadToCloudClipboard')) { $d.SetData($f, (New-Object System.IO.MemoryStream(,[BitConverter]::GetBytes([int]0)))) }
[System.Windows.Forms.Clipboard]::SetDataObject($d, $true)`
// (Taken off only if what's there is still it.)
const WIN_UNSECRET = `$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
${WIN_TEXT}
if ([System.Windows.Forms.Clipboard]::GetText() -ceq $t) { [System.Windows.Forms.Clipboard]::Clear() }`
// PowerShell's arguments and stdin to put a password on Windows' clipboard, or take it off (clear).
export const winSecret = (text, { clear = false } = {}) => ({ args: ps(clear ? WIN_UNSECRET : WIN_SECRET), input: Buffer.from(String(text)).toString('base64') })
// A Mac's change count alone, which macOS never asks about: nothing on the clipboard is read (a
// helper built before `count`: its read, stopped at the count where macOS would ask).
const MAC_COUNT = () => [['count', ...board()], ['read', ...board(), '--asked']]
const MAC_CLEARED = JSON.stringify({ text: '', concealed: true })
export async function writeSecret(text) {
  const c = can()
  if (!c.write || (OS === 'linux' && !STAND_IN)) throw Object.assign(new Error(c.why || 'Linux\'s clipboard tools can\'t mark a password for clipboard managers to leave alone.'), { code: 'unavailable' })
  let count = null
  if (STAND_IN) {
    const was = readStandIn()
    count = (Number(was.count) || 0) + 1
    const os = was.os || OS
    const types = os === 'windows' ? [WIN_EXCLUDE, WIN_HISTORY, 'CanUploadToCloudClipboard'] : ['org.nspasteboard.ConcealedType']
    fs.writeFileSync(STAND_IN, JSON.stringify({ os, count, types, history: 0, kind: 'text', text, local: os === 'mac' }))
  } else if (OS === 'mac') {
    count = JSON.parse((await run(clipBin(), ['write', ...board()], { input: JSON.stringify({ text, concealed: true }) })).toString('utf8')).count ?? null
  } else {
    const w = winSecret(text)
    await run('powershell.exe', w.args, { input: w.input })
  }
  // (The one copied before is let go only once this one's there: if this one couldn't be copied,
  // that one still comes off in its time.)
  clearTimeout(secret?.timer)
  const mine = { count, text }
  mine.timer = setTimeout(() => { if (secret === mine) { secret = null; unsecret(mine).catch(() => {}) } }, secretMs())
  mine.timer.unref?.()
  secret = mine
  return { clears: Math.round(secretMs() / 1000) }
}
function unsecretStandIn(count) {
  const now = readStandIn()
  if (Number(now.count) === count) fs.writeFileSync(STAND_IN, JSON.stringify({ os: now.os, count: count + 1, types: [], kind: 'empty' }))
}
async function unsecret({ count, text }) {
  if (STAND_IN) return unsecretStandIn(count)
  if (OS === 'mac') {
    const [ask, older] = MAC_COUNT()
    const now = JSON.parse((await run(clipBin(), ask).catch(() => run(clipBin(), older))).toString('utf8'))
    if (now.count === count) await run(clipBin(), ['write', ...board()], { input: MAC_CLEARED })
    return
  }
  const w = winSecret(text, { clear: true })
  await run('powershell.exe', w.args, { input: w.input })
}
// Bridge AI stopping (quit, or started again by an update) before its time: taken off as it goes,
// the same way, if it's still what's there.
process.once('exit', () => {
  const m = secret
  secret = null
  if (!m) return
  try {
    if (STAND_IN) return unsecretStandIn(m.count)
    const sync = (bin, args, input) => execFileSync(bin, args, { input, timeout: 5000, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
    if (OS === 'mac') {
      const [ask, older] = MAC_COUNT()
      let out
      try { out = sync(clipBin(), ask) } catch { out = sync(clipBin(), older) }
      if (JSON.parse(out.toString('utf8')).count === m.count) sync(clipBin(), ['write', ...board()], MAC_CLEARED)
      return
    }
    const w = winSecret(m.text, { clear: true })
    sync('powershell.exe', w.args, w.input)
  } catch { /* stopping anyway */ }
})

// Copy Here, Paste There: fn() each time the clipboard changes (a Mac: bridgeclip watch, which looks
// only at its change count). Returns stop().
export function watch(fn, { every = 500 } = {}) {
  const c = can()
  if (!c.watch) return () => {}
  if (STAND_IN) {
    let last = readStandIn().count ?? 0
    const t = setInterval(() => { const n = readStandIn().count ?? 0; if (n !== last) { last = n; fn() } }, Math.max(100, every))
    t.unref?.()
    return () => clearInterval(t)
  }
  const p = spawn(clipBin(), ['watch', ...board(), '--every', String(every)], { stdio: ['pipe', 'pipe', 'ignore'] })
  let first = true
  let buf = ''
  p.stdout.on('data', (d) => {
    buf += d.toString('utf8')
    let i
    while ((i = buf.indexOf('\n')) >= 0) { buf = buf.slice(i + 1); if (first) first = false; else fn() }
  })
  p.on('error', () => {})
  return () => { try { p.stdin.end(); p.kill() } catch { /* gone */ } }
}
