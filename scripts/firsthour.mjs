#!/usr/bin/env node
// The first hour of a new install, for Fresh install (.github/workflows/fresh-install.yml): what a
// person does once Bridge AI has opened, done against the app as it was installed on a clean
// machine. A CI machine has no microphone and no one signed in to an agent, so a recording stands in
// for the microphone (the computer's own voice saying a sentence, a tone where it has none) and the
// tests' stand-in Claude Code (test/stand-ins/claude.cjs) is put where Claude Code's installer puts
// it. Never a real model's provider: the speech engine is the app's own, on this computer, with
// Whisper base (its smallest model, from Hugging Face as the app downloads it).
//   node scripts/firsthour.mjs ready [label]        its server answers, with its key; what setup suggests
//   node scripts/firsthour.mjs stand-in             the stand-in Claude Code, in ~/.local/bin
//   node scripts/firsthour.mjs dictate <label>      a first dictation: asked for a model, Whisper base
//                                                   downloaded, the recording comes back as its words
//   node scripts/firsthour.mjs dictate <label> again   another, on a speech engine started afresh
//   node scripts/firsthour.mjs chat <label>         a first chat with Claude Code: it answers, twice
//   node scripts/firsthour.mjs chats                the chats from before are still there (after reopening)
//   node scripts/firsthour.mjs look <label>         (macOS, Linux) a picture of the screen, and where
//                                                   each of Bridge AI's windows is against the work area
//   node scripts/firsthour.mjs setup                (macOS) its setup gone through, as on Windows
//   node scripts/firsthour.mjs quit | open          (macOS, Linux) quit as a person quits it; opened again
//   node scripts/firsthour.mjs clean-temp           (macOS) its temporary files taken, as macOS's cleaner does
// BASE: its server (http://127.0.0.1:7420). FOR_HOME: the home folder of the person it's installed
// for (this account's). DATA: its data folder (~/.bridge-ai there). OUT: where the pictures,
// windows.txt and findings.txt go. What's wrong goes in findings.txt and is said as an error; the
// job's last step fails on it, so every step still runs and keeps what it saw (as windesk.ps1 does).
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BASE = process.env.BASE || 'http://127.0.0.1:7420'
const HOME = process.env.FOR_HOME || os.homedir()
const DATA = process.env.DATA || path.join(HOME, '.bridge-ai')
const OUT = path.resolve(process.env.OUT || 'out')
const IS_MAC = process.platform === 'darwin'
const IS_WIN = process.platform === 'win32'
const APP = 'Bridge AI'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const say = (s) => console.log(s)
function finding(line) {
  console.log(`::error::${line}`)
  fs.appendFileSync(path.join(OUT, 'findings.txt'), `${line}\n`)
}
const key = () => { try { return fs.readFileSync(path.join(DATA, 'api-token'), 'utf8').trim() } catch { return '' } }
// Its server, with its key (read each time: it makes it as it starts). { status, json, text }; status
// 0 when nothing answered.
async function api(p, { method = 'GET', body, type, timeout = 30000 } = {}) {
  const headers = { Authorization: `Bearer ${key()}` }
  if (body !== undefined && !Buffer.isBuffer(body)) headers['content-type'] = 'application/json'
  if (type) headers['content-type'] = type
  try {
    const res = await fetch(`${BASE}/api${p}`, { method, headers, body: body === undefined ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body), signal: AbortSignal.timeout(timeout) })
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* not JSON */ }
    return { status: res.status, json, text }
  } catch (e) { return { status: 0, json: null, text: e.cause?.code || e.message } }
}
const until = async (fn, ms, every = 1000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await sleep(every) } }
const saidOf = (r) => r.json?.error || r.text.slice(0, 300)

// ---------- Its server answers ----------
async function ready(label = 'ready') {
  const v = await until(async () => { const r = await api('/version', { timeout: 3000 }); return r.status === 200 && r.json }, 120000)
  if (!v) { finding(`${label}: its server didn't answer on ${BASE} within 2 minutes`); return null }
  const setup = (await api('/setup')).json || {}
  say(`${label}: Bridge AI ${v.version} answers (pid ${v.pid}); setup ${setup.done ? 'done' : 'not done yet'}, suggesting the name ${JSON.stringify(setup.suggested?.name ?? null)}`)
  // A name with accents in it comes through whole, not as other letters.
  const name = process.env.EXPECT_NAME
  if (name && setup.suggested?.name && !String(name).includes(setup.suggested.name)) finding(`${label}: setup suggests the name ${JSON.stringify(setup.suggested.name)} for ${JSON.stringify(name)}`)
  return v
}

// ---------- The stand-in Claude Code, where its installer puts it ----------
// ~/.local/bin/claude, a script that runs the stand-in on this machine's Node (Windows: claude.cmd,
// as npm's own are, finding the stand-in beside it, so a folder named in other letters is never
// read in cmd.exe's code page). The stand-in signs in by itself (its auth status says so).
function standIn() {
  const bin = path.join(HOME, '.local', 'bin')
  const lib = path.join(HOME, '.local', 'share', 'claude-stand-in')
  fs.mkdirSync(bin, { recursive: true })
  fs.mkdirSync(lib, { recursive: true })
  for (const f of ['claude.cjs', 'open.cjs']) fs.copyFileSync(path.join(ROOT, 'test', 'stand-ins', f), path.join(lib, f))
  if (IS_WIN) fs.writeFileSync(path.join(bin, 'claude.cmd'), `@"${process.execPath}" "%~dp0..\\share\\claude-stand-in\\claude.cjs" %*\r\n`)
  else fs.writeFileSync(path.join(bin, 'claude'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(lib, 'claude.cjs')}" "$@"\n`, { mode: 0o755 })
  say(`The stand-in Claude Code is in ${bin}`)
  return bin
}

// ---------- A first dictation ----------
const SENTENCE = 'Hello from Bridge. This is my first dictation.'
const HEARD = /hello|bridge|dictation/i
// A recording to stand in for the microphone: the computer's own voice saying SENTENCE (macOS's
// say, Windows' speech synthesizer, eSpeak NG on Linux), as a WAV; a second of a tone where it has
// none. { file, words } (words: false for the tone).
function recording() {
  const file = path.join(OUT, 'dictation.wav')
  try {
    if (IS_MAC) execFileSync('say', ['-o', file, '--file-format=WAVE', '--data-format=LEI16@16000', SENTENCE], { timeout: 60000 })
    else if (IS_WIN) {
      execFileSync('powershell', ['-NoProfile', '-Command', 'Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo 16000, ([System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen), ([System.Speech.AudioFormat.AudioChannel]::Mono); $s.SetOutputToWaveFile($env:WAV, $f); $s.Speak($env:SAY); $s.Dispose()'], { env: { ...process.env, WAV: file, SAY: SENTENCE }, timeout: 60000 })
    } else execFileSync(spawnSync('sh', ['-c', 'command -v espeak-ng']).status === 0 ? 'espeak-ng' : 'espeak', ['-w', file, SENTENCE], { timeout: 60000 })
    if (fs.statSync(file).size > 8000) return { file, words: true }
  } catch (e) { say(`(No voice to say it here: ${String(e.message).split('\n')[0]}. A tone instead.)`) }
  const n = 16000
  const pcm = Buffer.alloc(n * 2)
  for (let i = 0; i < n; i++) pcm.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 220 * i / 16000) * 8000), i * 2)
  fs.writeFileSync(file, Buffer.concat([wavHead(pcm.length), pcm]))
  return { file, words: false }
}
function wavHead(bytes, rate = 16000) {
  const b = Buffer.alloc(44)
  b.write('RIFF', 0, 'ascii'); b.writeUInt32LE(36 + bytes, 4); b.write('WAVE', 8, 'ascii')
  b.write('fmt ', 12, 'ascii'); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22)
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34)
  b.write('data', 36, 'ascii'); b.writeUInt32LE(bytes, 40)
  return b
}
const transcribe = (rec) => api('/transcribe', { method: 'POST', body: fs.readFileSync(rec.file), type: 'audio/wav', timeout: 300000 })
// What came back, checked: the words (the tone's are none), on the model picked, not another
// standing in for it.
function heard(label, r, rec) {
  if (r.status !== 200) return finding(`${label}: a dictation didn't come back as text (${r.status || 'no answer'}): ${saidOf(r)}`)
  const { text = '', engine = '', note = null, fellBack = null } = r.json || {}
  say(`${label}: ${JSON.stringify({ text, engine, ...(note ? { note } : {}) })}`)
  if (rec.words && !String(text).trim()) finding(`${label}: "${SENTENCE}" came back as no words at all (${engine || 'no engine said'})`)
  else if (rec.words && !HEARD.test(text)) console.log(`::warning::${label}: "${SENTENCE}" came back as "${text}"`)
  if (note || fellBack) finding(`${label}: another model wrote it: ${note || JSON.stringify(fellBack)}`)
}
async function dictate(label, again) {
  const rec = recording()
  if (!again) {
    // As a new person's first: nothing downloaded yet, so it asks for a model (or the Mac's own
    // speech writes it, on macOS 26).
    const first = await transcribe(rec)
    if (first.status === 409 && first.json?.code === 'needs-model') say(`${label}: the first dictation asks for a speech model first: ${first.json.error}`)
    else if (first.status === 200) say(`${label}: the first dictation, before any download: ${JSON.stringify(first.json)}`)
    else finding(`${label}: the first dictation said ${first.status || 'nothing'}: ${saidOf(first)}`)
    const sp = await api('/speech', { timeout: 90000 })
    say(`The speech engine here: ${JSON.stringify(sp.json?.machine?.sherpa ?? null)}`)
    if (!sp.json?.machine?.sherpa?.ok) finding(`${label}: the speech engine doesn't load here: ${sp.json?.machine?.sherpa?.error || saidOf(sp)}`)
    await api('/settings', { method: 'PATCH', body: { speech: { model: 'whisper-base' } } })
    await api('/voice/setup', { method: 'POST', body: {} })
    const t0 = Date.now()
    const v = await until(async () => { const s = (await api('/voice')).json; return (s?.model?.have || s?.error) && s }, 6 * 60000, 2000)
    if (!v?.model?.have) return finding(`${label}: Whisper base didn't download: ${v?.error || 'not within 6 minutes'}`)
    say(`Whisper base downloaded in ${Math.round((Date.now() - t0) / 1000)} s`)
  } else {
    // Its engine let go (Let go now, as after 5 minutes unused), so this one starts a new one.
    const went = (await api('/footprint/let-go', { method: 'POST', body: { kind: 'speech' } })).json?.went || []
    say(`Let go now: ${went.map((x) => x.label).join(', ') || 'nothing was loaded'}`)
    await sleep(3000)
  }
  heard(label, await transcribe(rec), rec)
}

// ---------- A first chat with an agent ----------
// Started as Home's box starts one, in a folder of the person's (with a space and an accent in its
// name), with a first message the stand-in takes as "work on each message for 2 s, then answer
// Done with turn N." Then one more message, answered too. Its pane is kept in chats.json.
const transcriptOf = async (pane) => JSON.stringify((await api(`/agents/${encodeURIComponent(pane)}/transcript`)).json || {})
// eslint-disable-next-line no-control-regex
const screenOf = async (pane) => ((await api(`/agents/${encodeURIComponent(pane)}/screen?lines=12`)).json?.ansi || '').replace(/\x1b\][^\x07]*\x07|\x1b\[[0-9;?]*[A-Za-z]/g, '').split(/\r?\n/).filter((l) => l.trim()).slice(-6).join(' | ')
async function chat(label) {
  const claude = ((await api('/agents/catalog')).json || []).find((a) => a.kind === 'claude')
  if (!claude?.installed) return finding(`${label}: Claude Code isn't found, though it's in ${path.join(HOME, '.local', 'bin')}`)
  say(`Claude Code found at ${claude.path}`)
  const folder = path.join(HOME, `First project ${label.replace(/^\d+-/, '')} Zoë`)
  fs.mkdirSync(folder, { recursive: true })
  const t0 = Date.now()
  const r = await api('/agents/launch', { method: 'POST', body: { kind: 'claude', cwd: folder, label: 'First chat', prompt: 'busy 2', typed: true }, timeout: 60000 })
  const pane = r.json?.paneId
  if (!pane) return finding(`${label}: Claude Code didn't start (${r.status || 'no answer'}): ${saidOf(r)}`)
  const answered = (n) => until(async () => (await transcriptOf(pane)).includes(`Done with turn ${n}.`), 90000)
  if (!(await answered(1))) return finding(`${label}: Claude Code's first answer didn't show in its chat within 90 s; its screen: ${await screenOf(pane)}`)
  say(`${label}: Claude Code answered in ${Math.round((Date.now() - t0) / 1000)} s`)
  await sleep(2500)
  const sent = await api(`/agents/${encodeURIComponent(pane)}/prompt`, { method: 'POST', body: { text: 'Hello from the first hour' } })
  if (sent.status !== 200) return finding(`${label}: a second message to Claude Code wasn't sent (${sent.status}): ${saidOf(sent)}`)
  if (!(await answered(2))) return finding(`${label}: Claude Code's answer to a second message didn't show within 90 s; its screen: ${await screenOf(pane)}`)
  say(`${label}: Claude Code answered a second message`)
  const kept = path.join(OUT, 'chats.json')
  const list = fs.existsSync(kept) ? JSON.parse(fs.readFileSync(kept, 'utf8')) : []
  fs.writeFileSync(kept, JSON.stringify([...list, { label, pane, folder }], null, 2))
}
// The chats started before (chats.json) are still there once it opens again: open, or in Closed
// agents (looked for again for up to 30 s, while its server takes them up again).
async function chats(label = 'chats') {
  const kept = path.join(OUT, 'chats.json')
  const list = fs.existsSync(kept) ? JSON.parse(fs.readFileSync(kept, 'utf8')) : []
  const where = async (c) => {
    const fleet = (await api('/fleet?all=1')).json || {}
    if ((fleet.agents || []).some((a) => a.paneId === c.pane || a.cwd === c.folder)) return 'open'
    if (JSON.stringify((await api('/archive')).json || {}).includes(JSON.stringify(c.folder).slice(1, -1))) return 'in Closed agents'
    return null
  }
  for (const c of list) {
    const found = await until(() => where(c), 30000, 2000)
    if (found) say(`${label}: ${c.label}'s chat is ${found}`)
    else finding(`${label}: ${c.label}'s chat (in ${c.folder}) is gone after Bridge AI opened again`)
  }
}

// ---------- What's on the screen (macOS, Linux; Windows: windesk.ps1's Note-Desk) ----------
const MACDESK = process.env.MACDESK || path.join(os.tmpdir(), 'macdesk')
// Every screen ({ frame, work }) and every window ({ process, title, frame }) on the screen.
function desk() {
  if (IS_MAC) return JSON.parse(execFileSync(MACDESK, ['desk'], { encoding: 'utf8', timeout: 30000 }))
  // Linux, on Xvfb with no window manager: the screen is all work area.
  const [w, h] = execFileSync('xdotool', ['getdisplaygeometry'], { encoding: 'utf8' }).trim().split(/\s+/).map(Number)
  const ids = spawnSync('xdotool', ['search', '--onlyvisible', '--class', 'bridge'], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean)
  const windows = ids.map((id) => {
    const g = Object.fromEntries(execFileSync('xdotool', ['getwindowgeometry', '--shell', id], { encoding: 'utf8' }).trim().split('\n').map((l) => l.split('=')))
    const title = spawnSync('xdotool', ['getwindowname', id], { encoding: 'utf8' }).stdout.trim()
    return { process: APP, title, frame: { x: Number(g.X), y: Number(g.Y), width: Number(g.WIDTH), height: Number(g.HEIGHT) } }
  })
  return { screens: [{ frame: { x: 0, y: 0, width: w, height: h }, work: { x: 0, y: 0, width: w, height: h }, primary: true }], windows }
}
// Where each window is against the work area of the screen it's most on: whole, or what's off it
// (a point of slack for rounding), in words.
export function placed(d, processes = [APP]) {
  return d.windows.filter((w) => processes.includes(w.process) && (w.layer ?? 0) < 24 && (w.alpha ?? 1) > 0 && w.frame.width > 1 && w.frame.height > 1).map((w) => {
    const f = w.frame
    let best = null
    let most = 0
    for (const s of d.screens) {
      const ox = Math.max(0, Math.min(f.x + f.width, s.frame.x + s.frame.width) - Math.max(f.x, s.frame.x))
      const oy = Math.max(0, Math.min(f.y + f.height, s.frame.y + s.frame.height) - Math.max(f.y, s.frame.y))
      if (ox * oy > most) { most = ox * oy; best = s }
    }
    const off = []
    if (!best) off.push('off every screen')
    else {
      const a = best.work
      if (f.x < a.x - 1) off.push(`${a.x - f.x} px past the left`)
      if (f.y < a.y - 1) off.push(`${a.y - f.y} px past the top (under the menu bar)`)
      if (f.x + f.width > a.x + a.width + 1) off.push(`${f.x + f.width - a.x - a.width} px past the right`)
      if (f.y + f.height > a.y + a.height + 1) off.push(`${f.y + f.height - a.y - a.height} px past the bottom (or under the Dock)`)
    }
    const screen = best ? `work area ${best.work.x},${best.work.y} ${best.work.width}x${best.work.height}` : ''
    return { process: w.process, title: w.title, frame: `${f.x},${f.y} ${f.width}x${f.height}`, screen, whole: !off.length, off: off.join(', ') }
  })
}
function shot(file) {
  // (A picture can wait on a permission no one is there to give: 20 seconds at most.)
  if (IS_MAC) return spawnSync('screencapture', ['-x', file], { timeout: 20000 })
  if (spawnSync('import', ['-window', 'root', file], { timeout: 20000 }).status !== 0) say(`(No picture of the screen: ImageMagick's import isn't here.)`)
}
async function look(label) {
  let d
  try { d = desk() } catch (e) { return finding(`${label}: what's on the screen couldn't be read: ${String(e.message).split('\n')[0]}`) }
  fs.writeFileSync(path.join(OUT, `${label}.json`), JSON.stringify(d, null, 2))
  shot(path.join(OUT, `${label}.png`))
  const p = placed(d)
  const screens = d.screens.map((s) => `${s.frame.width}x${s.frame.height}${s.scale ? ` at ${s.scale}%` : ''}, work area ${s.work.x},${s.work.y} ${s.work.width}x${s.work.height}`).join('; ')
  const lines = [`[${new Date().toISOString().slice(11, 19)}] ${label} (${screens})`, ...p.map((x) => `  ${x.process} '${x.title}' at ${x.frame}: ${x.whole ? 'whole on the screen' : `NOT whole: ${x.off}`}`)]
  if (!p.length) lines.push('  (none of its windows on the screen)')
  say(lines.join('\n'))
  fs.appendFileSync(path.join(OUT, 'windows.txt'), `${lines.join('\n')}\n`)
  for (const x of p.filter((y) => !y.whole)) finding(`${label}: ${x.process} '${x.title}' at ${x.frame} isn't whole on the screen (${x.screen}): ${x.off}`)
  return p
}

// ---------- Its setup, quitting and opening (macOS through Accessibility; Linux by its process) ----------
const press = (names, within, tries = 8) => spawnSync(MACDESK, ['press', APP, ...names, ...(within ? ['--within', within] : []), '--tries', String(tries)], { stdio: 'inherit', timeout: 120000 }).status === 0
// Its setup's own buttons, as a person goes through it: what it suggests on each step, then Start.
async function setup() {
  for (let i = 1; i <= 6; i++) {
    if (!press(['Set up Node.js', 'Continue', 'Start', 'Import * project*'], 'Set up Bridge AI')) { say('The setup is done (or has no button to press)'); break }
    await sleep(5000)
    await look(`3-setup-${i}`)
  }
  await sleep(5000)
  const s = (await api('/setup')).json
  if (!s?.done) finding('Its setup was gone through, but Bridge AI doesn\'t have it done')
}
// The app's own process (not its helpers, its windows' or its server's): on Linux, a process of its
// program (APPEXE) with no --type= (Chromium's helpers) and no script to run (its server), that none
// of the others started.
const appPids = () => {
  if (IS_MAC) return spawnSync('pgrep', ['-f', `${APP}.app/Contents/MacOS/${APP}`], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean).map(Number)
  let exe = process.env.APPEXE || '/opt/Bridge AI/bridge-ai'
  try { exe = fs.realpathSync(exe) } catch { /* as given */ }
  const ours = []
  for (const pid of fs.readdirSync('/proc').filter((d) => /^\d+$/.test(d))) {
    try {
      if (fs.readlinkSync(`/proc/${pid}/exe`) !== exe) continue
      const args = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0')
      if (args.some((a) => a.startsWith('--type=') || /\.js$/.test(a))) continue
      ours.push({ pid: Number(pid), ppid: Number(/^\d+ \(.*\) \S+ (\d+)/.exec(fs.readFileSync(`/proc/${pid}/stat`, 'utf8'))?.[1]) })
    } catch { /* gone, or not ours to read */ }
  }
  return ours.filter((p) => !ours.some((q) => q.pid === p.ppid)).map((p) => p.pid)
}
async function quit() {
  if (!appPids().length) return finding('quit: Bridge AI wasn\'t running to quit')
  // As a person quits it: Bridge AI › Quit Bridge AI (macOS), or the computer ending it (Linux).
  if (IS_MAC) { if (spawnSync(MACDESK, ['menu', APP, APP, `Quit ${APP}`], { stdio: 'inherit' }).status !== 0) finding('quit: its menu had no Quit Bridge AI to choose') } else for (const pid of appPids()) { try { process.kill(pid, 'SIGTERM') } catch { /* gone */ } }
  if (await until(() => !appPids().length, 20000)) return say('quit: Bridge AI quit')
  // Something it asks first, answered as a person would.
  await look('quit-asks')
  if (IS_MAC) press(['Quit', 'Quit Anyway', 'Quit Bridge AI'], null, 2)
  if (!(await until(() => !appPids().length, 20000))) finding(`quit: Bridge AI was still running 40 s after Quit (${appPids().join(', ')})`)
}
async function open(label = 'opened-again') {
  if (IS_MAC) spawnSync('open', [process.env.APP || `/Applications/${APP}.app`], { stdio: 'inherit' })
  else spawn(process.env.APPEXE || 'bridge-ai', [], { detached: true, stdio: 'ignore' }).unref()
  if (!(await until(() => appPids().length, 60000))) return finding(`${label}: Bridge AI didn't start within a minute of being opened`)
  // Its opening screen (380 wide) is up until the server it goes on with answers, which on a slow Mac
  // took longer than the 10 s below (3.30.0-beta.8's macOS 15 on Intel): its own window first.
  const itsOwn = () => { try { return placed(desk()).some((x) => Number(/ (\d+)x\d+/.exec(x.frame)?.[1]) > 500) } catch { return false } }
  if (IS_MAC) await until(itsOwn, 90000, 1000)
  // A server still running from before can be started again as the app opens (to hand it what the
  // app gives only a server it starts): its answer is waited for until it's the same for 10 s.
  let pid = null
  let since = Date.now()
  await until(async () => {
    const now = (await api('/version', { timeout: 3000 })).json?.pid ?? null
    if (now !== pid) { pid = now; since = Date.now() }
    return pid && Date.now() - since >= 10000
  }, 60000)
  const v = await ready(label)
  if (!v) return
  await sleep(3000) // its window draws
  const p = await look(label)
  if (p && !p.length) finding(`${label}: Bridge AI opened again with no window on the screen`)
}

// ---------- macOS's cleaner of temporary files (com.apple.bsd.dirhelper) ----------
// It empties each account's temporary folder ($TMPDIR) of files 3 days old, at 3:35 every night, and
// Bridge AI can be open across it. Its files there are made 4 days old and macOS's own cleaner run
// (as the job's account can, with sudo); any it didn't take (it may go by a date nothing but time
// changes) are taken as it would, files only, its folders left empty.
function cleanTemp() {
  const tmp = execFileSync('getconf', ['DARWIN_USER_TEMP_DIR'], { encoding: 'utf8' }).trim()
  const files = []
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else files.push(p) } }
  for (const e of fs.readdirSync(tmp, { withFileTypes: true })) if (/^bridge-/.test(e.name)) { const p = path.join(tmp, e.name); if (e.isDirectory()) walk(p); else files.push(p) }
  say(`Bridge AI's temporary files in ${tmp}: ${files.map((f) => path.relative(tmp, f)).join(', ') || 'none'}`)
  const old = new Date(Date.now() - 4 * 24 * 3600 * 1000)
  for (const f of files) { try { fs.lutimesSync(f, old, old) } catch { /* gone already */ } }
  const run = spawnSync('sudo', ['-n', 'launchctl', 'kickstart', 'system/com.apple.bsd.dirhelper'], { encoding: 'utf8', timeout: 60000 })
  spawnSync('sleep', ['5'])
  const left = files.filter((f) => { try { fs.lstatSync(f); return true } catch { return false } })
  say(`macOS's cleaner ${run.status === 0 ? 'ran' : `didn't run (${(run.stderr || '').trim() || run.status})`} and took ${files.length - left.length} of them`)
  for (const f of left) fs.rmSync(f, { force: true })
  if (left.length) say(`Taken as it would: ${left.map((f) => path.relative(tmp, f)).join(', ')}`)
}

const [step, label, more] = process.argv.slice(2)
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const steps = {
    ready: () => ready(label),
    'stand-in': standIn,
    dictate: () => dictate(label || 'dictation', more === 'again'),
    chat: () => chat(label || 'chat'),
    chats: () => chats(label),
    look: () => look(label || 'screen'),
    setup,
    quit,
    open: () => open(label),
    'clean-temp': cleanTemp,
  }
  if (!steps[step]) { console.log(`firsthour.mjs ${Object.keys(steps).join(' | ')}`); process.exit(2) }
  fs.mkdirSync(OUT, { recursive: true })
  await steps[step]()
}
