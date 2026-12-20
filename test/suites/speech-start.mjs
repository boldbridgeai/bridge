// The speech engine that can't start or can't run (server/asr.js, asr-worker.js, speech.js, voice.js,
// lockdown.js), with stand-ins only: no mic, no real model, no download from anywhere.
//   The cause people met ("The speech engine stopped (1): Node.js v24.22.3"): the list of the app's
//   files a process on the app's Node is held to (lockdown.js) is kept in a temporary folder, which
//   a computer's cleaner empties of files a few days old (macOS's each night) while the server runs;
//   every speech engine started after that stopped as it loaded, and only Node's last line, its
//   version, was said. Here, on this Node with Electron's stood in for and lockdown.js first, as
//   the built app runs its server: a worker on a list that's gone stops so; the server's own, its list
//   taken (the file, then its folder) or left days old, still starts its engine.
//   Each way it can fail, said in words with what to do, never Node's last line: a library that
//   doesn't load, a process that stops as it starts (not started again at once: no loop, one line in
//   the log for each stop, the same words for a request a moment later), a model file missing, cut
//   short or damaged (set aside, and downloaded again by itself), a path with spaces and letters
//   beyond English. And when the model picked can't run, another way that works writes the
//   dictation, one line saying so: another speech model here, or the Mac's own speech; only when
//   none can is there an error, in its words, with the speech service picked for meetings offered
//   for a click (never used for dictation by itself). The list kept for processes on the app's Node:
//   refused when it's not there or not word for word, never followed through a link; a file of the
//   app's own refused is said as that; a model's download never writes through a link.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import http from 'node:http'
import Module from 'node:module'
import { spawn } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { startKit, startSpeechModels, checks, until, sleep, ROOT, OUT, TEST, IS_WIN } from '../lib/harness.mjs'
import { rawIn } from '../../shared/failures.js'

const { ok, skip, done } = checks('speech-start')
const DIR = path.join(OUT, 'speech-start')
fs.rmSync(DIR, { recursive: true, force: true })
fs.mkdirSync(DIR, { recursive: true })
process.env.BRIDGE_HOME = path.join(DIR, 'data')
const asr = await import('../../server/asr.js')
const STAND_IN = path.join(TEST, 'stand-ins', 'sherpa.cjs')
const NODE_VERSION = /^Node\.js v\d/

// ---------- What it says, from what a stopped process wrote ----------
const read = [
  ['the list of the app\'s files gone (what people met)', `node:fs:441\n    return binding.readFileUtf8(path, stringToFlags(options.flag));\n                   ^\n\nError: ENOENT: no such file or directory, open '/var/folders/gz/x/T/bridge-root-Xa4TxM/app-root.list'\n    at Object.readFileSync (node:fs:441:20)\n    at listFrom (data:text/javascript;base64,AAAA:127:19)\n{\n  errno: -2,\n  code: 'ENOENT'\n}\n\nNode.js v24.22.3\n`, 'app', /couldn't check its own files for it\. Quit Bridge AI and open it again/],
  ['a library sherpa-onnx needs, missing', 'Error: dlopen(/Applications/Bridge AI.app/Contents/Resources/app-root/node_modules/sherpa-onnx-darwin-x64/sherpa-onnx.node, 0x0001): Library not loaded: @rpath/libonnxruntime.1.17.1.dylib\n  Referenced from: <x>\n\nNode.js v24.22.3\n', 'addon', /^This computer can't run the on-device speech engine \(a library it needs isn't there: libonnxruntime\.1\.17\.1\.dylib\)\.$/],
  ['a Linux too old for it', "/lib/x86_64-linux-gnu/libc.so.6: version `GLIBC_2.32' not found (required by /x/sherpa-onnx.node)\n", 'addon', /\(it needs GLIBC 2\.32 or later\)/],
  ['Windows, a DLL missing', 'Error: The specified module could not be found.\r\n\\\\?\\C:\\Prögrams Ünï\\Bridge AI\\sherpa-onnx.node\r\n    at Module._extensions..node (node:internal/modules/cjs/loader:1)\r\n\r\nNode.js v24.22.3\r\n', 'addon', /\(a library it needs isn't there\)/],
  ['a model onnxruntime can\'t read', 'libc++abi: terminating due to uncaught exception of type Ort::Exception: Load model from /Users/me/.bridge-ai/models/parakeet-v3/encoder.int8.onnx failed:Protobuf parsing failed.\n', 'model', /files are incomplete or damaged/],
  ['out of memory', "terminate called after throwing an instance of 'std::bad_alloc'\n  what():  std::bad_alloc\n", 'memory', /ran out of memory.*smaller speech model/],
  ['anything else', "file:///x/asr-worker.js:12\n  x.y()\n    ^\n\nTypeError: Cannot read properties of undefined (reading 'y')\n    at file:///x/asr-worker.js:12:5\n\nNode.js v24.22.3\n", 'crash', /^The speech engine couldn't start\. Try again; if it keeps happening, report it\.$/],
]
for (const [what, stderr, kind, says] of read) {
  const s = asr.stopped(stderr, { code: 1, at: 'start' })
  ok(s.kind === kind && says.test(s.message) && !/Node\.js v/.test(s.message) && !rawIn(s.message), `${what}: said in words (${kind}), never Node's last line or an error's own words (BR-268)`, s)
}
ok(asr.stopped('', { signal: 'SIGKILL' }).message === 'The speech engine stopped unexpectedly. Try again; if it keeps happening, report it.', 'a stop that wrote nothing: said as that')
{
  const CHANGED = "Bridge AI's own files changed (node_modules/sherpa-onnx-darwin-arm64/sherpa-onnx.node), so it won't run them. Install Bridge AI again."
  const s = asr.stopped("node:internal/x:1\n\nError: Bridge AI's server loads only its own code as it was built: node_modules/sherpa-onnx-darwin-arm64/sherpa-onnx.node has changed since it was built\n    at check (data:text/javascript;base64,AA:1:1) {\n  code: 'ERR_BRIDGE_CHANGED'\n}\n\nNode.js v24.22.3\n", { code: 1, at: 'start' })
  const said = asr.cantRunHere("sherpa-onnx doesn't load here: Bridge AI's server loads only its own code as it was built: node_modules/sherpa-onnx-darwin-arm64/sherpa-onnx.node isn't signed as the app is")
  ok(s.kind === 'changed' && s.message === CHANGED && said === CHANGED, 'a file of Bridge AI\'s own refused as it loads (changed, unsigned): said as Bridge AI\'s files changed, with its path, and to install it again, never as something this computer can\'t do', { s: s.message, said })
  ok(asr.cantRunHere('Bridge AI\'s server loads only its own code: "bufferutil" would come from /Users/me/.node_modules/bufferutil/index.js') === 'Bridge AI\'s own files changed (bufferutil), so it won\'t run them. Install Bridge AI again.', 'one from outside the app: the same, naming what was asked for')
}

// ---------- The cause, on Electron's Node stood in for, with lockdown.js ----------
const LOCKDOWN = path.join(ROOT, 'server', 'lockdown.js')
const ELECTRON = path.join(TEST, 'stand-ins', 'electron-node.mjs')
const flags = ['--import', pathToFileURL(ELECTRON).href, '--import', pathToFileURL(LOCKDOWN).href]
// A tiny model, for the stand-in engine (it checks the files are there).
const tiny = path.join(DIR, 'model')
fs.mkdirSync(tiny, { recursive: true })
for (const [n, b] of [['tokens.txt', '<unk> 0\n'], ['encoder.int8.onnx', 'enc'], ['decoder.int8.onnx', 'dec'], ['joiner.int8.onnx', 'join']]) fs.writeFileSync(path.join(tiny, n), b)
const MODEL = { key: 'tiny', id: 'tiny', dir: tiny, files: { tokens: 'tokens.txt', encoder: 'encoder.int8.onnx', decoder: 'decoder.int8.onnx', joiner: 'joiner.int8.onnx' }, sizes: { tokens: 8, encoder: 3, decoder: 3, joiner: 4 }, hotwords: false }

if (typeof Module.registerHooks !== 'function') skip('the cause on the app\'s Node', `this Node (${process.version}) can't hold files to a list as they load (Module.registerHooks), as the app's can`)
else {
  // The list as desktop/rootlist.js makes it (sha256, chip, path), of what these load from this checkout.
  const sha = (b) => crypto.createHash('sha256').update(b).digest('hex')
  const lines = []
  const walk = (d) => { for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) { const rel = `${d}/${e.name}`; if (e.isDirectory()) walk(rel); else if (/\.(c|m)?js$|\.json$/.test(e.name)) lines.push(`${sha(fs.readFileSync(path.join(ROOT, rel)))}\t-\t${rel}`) } }
  for (const d of ['server', 'shared', 'test/stand-ins']) walk(d)
  lines.push(`${sha(fs.readFileSync(path.join(ROOT, 'package.json')))}\t-\tpackage.json`)
  const listText = `${lines.join('\n')}\n`
  const tmp = path.join(DIR, 'tmp') // the computer's temporary folder, for these
  fs.mkdirSync(tmp, { recursive: true })
  const base = { PATH: process.env.PATH, HOME: path.join(DIR, 'home'), BRIDGE_HOME: path.join(DIR, 'own-data'), TMPDIR: tmp, TEMP: tmp, TMP: tmp, BRIDGE_SHERPA: STAND_IN, BRIDGE_SHERPA_LOG: path.join(DIR, 'own-sherpa.log'), ...(IS_WIN ? { SystemRoot: process.env.SystemRoot, USERPROFILE: path.join(DIR, 'home') } : {}) }

  // A worker started on a list that's gone: what people met. It stops as it starts, Node's version last.
  const gone = await new Promise((resolve) => {
    const p = spawn(process.execPath, [...flags, path.join(ROOT, 'server', 'asr-worker.js')], { cwd: ROOT, env: { ...base, BRIDGE_ROOT_LIST: path.join(tmp, 'bridge-root-gone', 'app-root.list'), BRIDGE_ROOT_LIST_SHA256: sha(listText) }, stdio: ['ignore', 'ignore', 'pipe', 'ipc'] })
    let err = ''
    p.stderr.on('data', (b) => { err += b })
    p.on('close', (code) => resolve({ code, err }))
    setTimeout(() => p.kill('SIGKILL'), 20000).unref()
  })
  const last = gone.err.trim().split(/\r?\n/).pop()
  const said = asr.stopped(gone.err, { code: gone.code, at: 'start' })
  ok(gone.code === 1 && NODE_VERSION.test(last) && /ENOENT.*app-root\.list/.test(gone.err), 'a speech engine started on a list of the app\'s files that\'s gone stops as it starts (1), Node\'s version the last thing it wrote: what people saw', { code: gone.code, last })
  ok(said.kind === 'app' && !/Node\.js/.test(said.message) && /ENOENT.*app-root\.list/.test(said.line), 'what it wrote, read: the error itself, and words to show for it', said)

  // A worker started as by the server, on the app's Node: { code, err, messages } once it ends (or is ended, after its probe's answer).
  const worker = (env) => new Promise((resolve) => {
    const p = spawn(process.execPath, [...flags, path.join(ROOT, 'server', 'asr-worker.js')], { cwd: ROOT, env: { ...base, ...env }, stdio: ['ignore', 'ignore', 'pipe', 'ipc'] })
    let err = ''
    const messages = []
    p.stderr.on('data', (b) => { err += b })
    p.on('message', (m) => { messages.push(m); if (m?.type === 'probe') p.kill() })
    p.on('close', (code) => resolve({ code, err, messages }))
    p.on('spawn', () => { try { p.send({ type: 'probe' }) } catch { /* gone */ } })
    setTimeout(() => p.kill('SIGKILL'), 20000).unref()
  })
  // Handed the list's hash but no list (it couldn't be kept for it): refused, on any computer, not run unchecked.
  const nolist = await worker({ BRIDGE_ROOT_LIST_SHA256: sha(listText) })
  ok(nolist.code !== 0 && /app-root\.list wasn't handed over/.test(nolist.err) && !nolist.messages.length && asr.stopped(nolist.err, { code: nolist.code, at: 'start' }).kind === 'app', 'a process handed the list\'s hash but no list stops as it starts, on any computer (not only in the Mac app), saying so', { code: nolist.code, err: nolist.err.slice(0, 300), messages: nolist.messages })
  // A file of its own changed since the list was made (the stand-in addon): refused as it loads, and said as that.
  const otherList = listText.replace(/^[0-9a-f]{64}(\t-\ttest\/stand-ins\/sherpa\.cjs)$/m, `${'0'.repeat(64)}$1`)
  const otherFile = path.join(tmp, 'changed-list', 'app-root.list')
  fs.mkdirSync(path.dirname(otherFile), { recursive: true })
  fs.writeFileSync(otherFile, otherList)
  const changedRun = await worker({ BRIDGE_ROOT_LIST: otherFile, BRIDGE_ROOT_LIST_SHA256: sha(otherList) })
  const probed = changedRun.messages.find((m) => m.type === 'probe')
  ok(otherList !== listText && probed && !probed.ok && /test\/stand-ins\/sherpa\.cjs has changed since it was built/.test(probed.error || '') && asr.cantRunHere(probed.error) === 'Bridge AI\'s own files changed (test/stand-ins/sherpa.cjs), so it won\'t run them. Install Bridge AI again.', 'the speech library changed since it was built: refused as it loads, and said as Bridge AI\'s own files changed, with its path', probed)

  // The server stood in for (stand-ins/own-node.mjs), started as desktop/main.js starts the app's.
  const host = spawn(process.execPath, [...flags, path.join(TEST, 'stand-ins', 'own-node.mjs')], { cwd: ROOT, env: { ...base, BRIDGE_ROOT_FD: '3', BRIDGE_ROOT_LIST_SHA256: sha(listText), BRIDGE_TEST_MODEL: JSON.stringify(MODEL), BRIDGE_ASR_RETRY_MS: '200' }, stdio: ['pipe', 'pipe', 'pipe', 'pipe'] })
  host.stdio[3].on('error', () => {})
  host.stdio[3].end(listText)
  let hostErr = ''
  host.stderr.on('data', (b) => { hostErr += b })
  const answers = []
  let buf = ''
  host.stdout.on('data', (b) => { buf += b; let i; while ((i = buf.indexOf('\n')) >= 0) { answers.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1) } })
  const ask = async (o) => { const n = answers.length; host.stdin.write(`${JSON.stringify(o)}\n`); return until(() => answers.length > n && answers[n], 30000, 50) }
  try {
    const up = await until(() => answers[0], 20000, 50)
    ok(up?.up && up.locked && up.list && fs.existsSync(up.list), 'the server, on Electron\'s Node stood in for: lockdown.js loaded first, the list handed over on its pipe and kept for its own processes', { up, err: hostErr.slice(-600) })
    const probe = await ask({ do: 'probe' })
    let heard = await ask({ do: 'hear' })
    ok(probe?.ok && heard?.text === 'Open the work tree in Claud Code.', 'its speech engine starts on that Node with lockdown.js, and hears', { probe, heard })
    const L1 = up.list

    // macOS's cleaner at 3:35, three days on: the file goes, its folder stays. The engine let go (as after 5 minutes unused).
    fs.rmSync(L1)
    await ask({ do: 'stop' })
    heard = await ask({ do: 'hear' })
    ok(heard?.text && !heard.error && heard.list && heard.list !== L1 && fs.existsSync(heard.list) && !fs.existsSync(L1), 'its kept list taken by a cleaner of temporary files: the next engine still starts and hears; the list is made again, in a new folder of its own', { heard, L1 })
    if (!IS_WIN) ok((fs.statSync(path.dirname(heard.list)).mode & 0o777) === 0o700 && (fs.statSync(heard.list).mode & 0o777) === 0o600, 'only you can open it, as the first')

    // Its folder gone too.
    fs.rmSync(path.dirname(heard.list), { recursive: true, force: true })
    await ask({ do: 'stop' })
    const again = await ask({ do: 'hear' })
    ok(again?.text && !again.error && fs.existsSync(again.list), 'its folder taken too: made again, and the engine starts', again)

    // The same size, other words (a byte changed): not kept as it is, made again.
    const sameSize = fs.readFileSync(again.list, 'utf8').replace(/^([0-9a-f])/, (c) => (c === 'a' ? 'b' : 'a'))
    fs.writeFileSync(again.list, sameSize)
    await ask({ do: 'stop' })
    const rewritten = await ask({ do: 'hear' })
    ok(rewritten?.text && !rewritten.error && rewritten.list !== again.list && fs.readFileSync(rewritten.list, 'utf8') === listText, 'a kept list of the same size with other words: made again, and the engine still starts (not refused until the server restarts)', { rewritten, was: again.list })
    // A link put where it was, to a file that's days old: never touched through it, a new one made.
    const target = path.join(tmp, 'elsewhere.list')
    fs.writeFileSync(target, listText)
    const days = new Date(Date.now() - 5 * 24 * 3600_000)
    fs.utimesSync(target, days, days)
    if (!IS_WIN) {
      fs.rmSync(rewritten.list)
      fs.symlinkSync(target, rewritten.list)
      await ask({ do: 'stop' })
      const linked = await ask({ do: 'hear' })
      ok(linked?.text && linked.list !== rewritten.list && Math.abs(fs.statSync(target).mtimeMs - days.getTime()) < 2000, 'a link where the kept list was: not followed, not touched; a new one made', { linked, targetAge: Date.now() - fs.statSync(target).mtimeMs })
      again.list = linked.list
    } else again.list = rewritten.list

    // Left alone for days: touched as each engine starts, so a cleaner leaves it.
    const old = new Date(Date.now() - 4 * 24 * 3600_000)
    fs.utimesSync(again.list, old, old)
    await ask({ do: 'stop' })
    const later = await ask({ do: 'hear' })
    const age = Date.now() - fs.statSync(later.list).mtimeMs
    ok(later?.text && later.list === again.list && age < 60_000, 'a kept list days old: touched as the next engine starts (the same file), so a cleaner of old files leaves it', { age, list: later.list })
    ok(!NODE_VERSION.test(hostErr.trim().split(/\r?\n/).pop() || ''), 'and nothing of the server\'s stopped', hostErr.slice(-400))
  } catch (e) {
    ok(false, `the app's Node stood in for crashed: ${e.stack}`)
    console.log(hostErr.slice(-2000))
  } finally { host.kill() }
}

// ---------- The engine's own checks of a model's files (asr-worker.js) ----------
{
  process.env.BRIDGE_SHERPA = STAND_IN
  const short = await asr.recognize({ ...MODEL, key: 'short', sizes: { ...MODEL.sizes, encoder: 999 } }, new Int16Array(1600)).then(() => null, (e) => e)
  ok(short?.kind === 'model' && /encoder\.int8\.onnx is incomplete/.test(short.message), 'a model file shorter than it should be: the engine says which, before sherpa-onnx is given it', short?.message)
  const missing = await asr.recognize({ ...MODEL, key: 'missing', files: { ...MODEL.files, joiner: 'nope.onnx' } }, new Int16Array(1600)).then(() => null, (e) => e)
  ok(missing?.kind === 'model' && /nope\.onnx is missing/.test(missing.message), 'one missing: the same', missing?.message)
  asr.stop()
}

// ---------- In the server, with the stand-in engine and a model served from here ----------
const served = await startSpeechModels('speech-start')
const wav = (seconds) => {
  const n = Math.round(seconds * 16000)
  const b = Buffer.alloc(44 + n * 2)
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22)
  b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 220 * i) / 16000) * 8000), 44 + i * 2)
  return b
}
const post = async (kit) => { const r = await fetch(`${kit.url}/api/transcribe`, { method: 'POST', headers: { 'content-type': 'audio/wav' }, body: wav(1) }); return { status: r.status, ...(await r.json().catch(() => ({}))) } }
const logOf = (kit) => { try { return fs.readFileSync(path.join(kit.dir, 'sherpa.log'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }
const serverLog = (kit) => kit.log()
const NO_NODE = (r) => !/Node\.js v\d/.test(JSON.stringify(r))

// A library that doesn't load, from the start: said in words, nothing offered that can't run.
const breakFile = (kit) => path.join(kit.dir, 'break.txt')
const nolib = await startKit('speech-start-nolib', { env: ({ bin }) => { fs.writeFileSync(path.join(path.dirname(bin), 'break.txt'), 'throw'); return served.env({ BRIDGE_SHERPA_BREAK: path.join(path.dirname(bin), 'break.txt') })({ bin }) }, config: { speech: { model: 'parakeet-v3' } } })
try {
  const v = await nolib.api('/voice')
  const r = await post(nolib)
  ok(v.model.usable === false && /^This computer can't run the on-device speech engine \(a library it needs isn't there: libonnxruntime\.1\.17\.1\.dylib\)\.$/.test(v.model.why || ''), 'sherpa-onnx\'s library doesn\'t load here: the mic\'s setup is told so in words, with what was missing', v.model)
  ok(r.status === 409 && /^This computer can't run the on-device speech engine \(a library it needs isn't there/.test(r.error || '') && r.code !== 'needs-model' && NO_NODE(r), 'a dictation says the same, and offers no download that couldn\'t run', r)
  const sp = await nolib.api('/speech')
  ok(/^sherpa-onnx doesn't load on this computer \(a library it needs isn't there: libonnxruntime\.1\.17\.1\.dylib\)$/.test(sp.hidden.find((h) => h.id === 'parakeet-v3')?.why || '') && /^Speech to text: sherpa-onnx doesn't load here \(native: a part of Bridge AI couldn't run on this computer\)$/m.test(nolib.log()) && !/^Speech to text: sherpa-onnx doesn't load here.*(?:dlopen|Library not loaded|\/)/m.test(nolib.log()), 'and Settings\' diagnostics say what\'s missing, in words, with its codes in the log and not what the loader said (BR-268: its paths)', { hidden: sp.hidden[0], log: nolib.log().slice(-800) })
} finally { nolib.stop() }

// Spaces and letters beyond English in the data folder's path (where models go), as a Windows
// user's own name has them; the rest of the server as any.
const odd = path.join(OUT, 'kits', 'speech-start Prögrams Ünï', 'Bridge Data Zoë')
fs.rmSync(path.dirname(odd), { recursive: true, force: true })
// (The engine lets go after 0.8 s unused here, so the next request starts a new one.)
const kit = await startKit('speech-start', { env: served.env({ BRIDGE_HOME: odd, BRIDGE_ASR_IDLE_MS: '800', BRIDGE_ASR_RETRY_MS: '1500', BRIDGE_SHERPA_BREAK: path.join(OUT, 'kits', 'speech-start-break.txt') }) })
const letGo = () => sleep(1300)
const BREAK = path.join(OUT, 'kits', 'speech-start-break.txt')
fs.rmSync(BREAK, { force: true })
const enc = path.join(odd, 'models', 'parakeet-v3', 'encoder.int8.onnx')
try {
  await kit.api('/setup', { name: 'Tester' })
  // A link planted where the encoder's part file goes, to a file elsewhere: the download never writes through it.
  const victim = path.join(path.dirname(odd), 'victim.txt')
  if (!IS_WIN) {
    fs.writeFileSync(victim, 'mine')
    fs.mkdirSync(path.join(odd, 'models', 'parakeet-v3'), { recursive: true })
    fs.symlinkSync(victim, `${enc}.part`)
  }
  await kit.api('/voice/setup', {})
  ok(!!(await until(async () => (await kit.api('/voice')).ready, 15000)), 'Parakeet downloads into a data folder whose path has spaces and letters beyond English')
  // Each wait for its file to take more (drain) left a listener behind, so a download of more than
  // ten writes had Node say "MaxListenersExceededWarning: … 11 error listeners added to
  // [WriteStream]" in the server's log (3.28.1, Fresh install's first hour).
  ok(!/listeners added to \[WriteStream\]/.test(serverLog(kit)), 'and its download leaves no listener behind as it writes: nothing about them in the server\'s log', serverLog(kit).split('\n').filter((l) => /MaxListeners/.test(l)))
  if (!IS_WIN) ok(fs.readFileSync(victim, 'utf8') === 'mine' && fs.lstatSync(enc).isFile() && served.sha(fs.readFileSync(enc)) === served.sha(served.files['encoder.int8.onnx']), 'a link planted where its part file goes: not written through (the file it leads to untouched), and the model whole', fs.readFileSync(victim, 'utf8').slice(0, 20))
  let r = await post(kit)
  ok(r.status === 200 && r.text === 'Open the work tree in Claud Code.' && fs.existsSync(enc), 'and a dictation is turned into text there', r)

  // Stops as it starts (as a worker did on a list that was gone): said in words, once in the log,
  // not started again for a moment, and the same words a moment later without another try.
  await letGo()
  fs.writeFileSync(BREAK, 'start')
  const broke0 = logOf(kit).filter((l) => l.broke).length
  r = await post(kit)
  const r2 = await post(kit)
  await sleep(300)
  const broke = logOf(kit).filter((l) => l.broke).length - broke0
  const logged = serverLog(kit).split('\n').filter((l) => /^Speech to text: the speech engine stopped as it started/.test(l))
  ok(r.status === 502 && r.error === 'The speech engine couldn\'t start. Try again; if it keeps happening, report it.' && r.cause === 'fail.speech.engine' && NO_NODE(r) && logged.some((l) => /TypeError: Cannot read properties of undefined \(reading 'OfflineRecognizer'\)/.test(l)), 'a speech engine that stops as it starts: said in words with its cause, never Node\'s last line; the error itself in the log (BR-268)', { r, logged })
  ok(r2.status === 502 && r2.error === r.error && broke === 1, 'no loop: started once, not again for the next request a moment later, which is told the same', { r2, started: broke })
  ok(logged.length === 1 && /\(1, pid \d+, crash\): TypeError: Cannot read properties/.test(logged[0]) && /at Object\.readFileSync|readFileUtf8/.test(serverLog(kit)), 'the server\'s log has it once: why, and what it wrote', logged)

  // As it was for people: the list gone. Said as that, with what to do.
  fs.writeFileSync(BREAK, 'list')
  await sleep(1700)
  r = await post(kit)
  ok(r.status === 502 && /^The speech engine couldn't start: Bridge AI couldn't check its own files for it\. Quit Bridge AI and open it again\.$/.test(r.error || '') && NO_NODE(r), 'stopped as it started on a list of the app\'s files that was gone: said so, with what to do', r)
  // Put right: a moment later, it starts.
  fs.rmSync(BREAK, { force: true })
  await sleep(1700)
  r = await post(kit)
  ok(r.status === 200 && r.text, 'what stopped it gone, the next request a moment later starts it, and it hears', r)

  // A model file cut short (a disk that filled, a copy): not a first download; Download again puts it right.
  await letGo()
  fs.truncateSync(enc, 1000)
  r = await post(kit)
  let v = await kit.api('/voice')
  ok(r.status === 409 && r.code === 'needs-model' && /^Parakeet's files are incomplete, so it can't run\. Download it again to fix it/.test(r.error || '') && v.model.partly && v.needs === 'model', 'a model file cut short: said as that (needs-model), and the mic offers to download it again', { r, partly: v.model.partly })
  served.asked.length = 0
  await kit.api('/voice/setup', {})
  ok(!!(await until(async () => (await kit.api('/voice')).ready, 15000)) && served.sha(fs.readFileSync(enc)) === served.sha(served.files['encoder.int8.onnx']), 'Download again: the file is whole again, matching its checksum', served.asked.map((a) => a.name))
  r = await post(kit)
  ok(r.status === 200 && r.text, 'and dictation works again', r)

  // One missing.
  fs.rmSync(path.join(odd, 'models', 'parakeet-v3', 'tokens.txt'))
  r = await post(kit)
  ok(r.status === 409 && r.code === 'needs-model' && /incomplete/.test(r.error || ''), 'a model file missing: the same', r)
  await kit.api('/voice/setup', {})
  await until(async () => (await kit.api('/voice')).ready, 15000)

  // Damaged, at its full size: the engine can't load it; its files are checked against their
  // SHA-256, the damaged one set aside, and the download offered again.
  await post(kit)
  await letGo()
  const fd = fs.openSync(enc, 'r+')
  fs.writeSync(fd, Buffer.from('DAMAGED'), 0, 7, 0)
  fs.closeSync(fd)
  await letGo()
  served.asked.length = 0
  r = await post(kit)
  ok(r.status === 409 && r.code === 'needs-model' && /^Parakeet's files are incomplete or damaged, so they were set aside and are downloading again\. Download it again to fix it\.$/.test(r.error || '') && NO_NODE(r), 'a model file damaged at its full size, and no other model here: the engine can\'t load it; it\'s found by its checksum, set aside, said so, and downloading again by itself', r)
  ok(/Parakeet couldn't be loaded \(Load model from .* failed:Protobuf parsing failed\.\); encoder\.int8\.onnx wasn't as downloaded/.test(serverLog(kit)), 'the server\'s log says what was wrong and what was set aside')
  ok(!!(await until(async () => (await kit.api('/voice')).ready, 15000)) && served.asked.map((a) => a.name).join() === 'encoder.int8.onnx' && served.sha(fs.readFileSync(enc)) === served.sha(served.files['encoder.int8.onnx']), 'put right in the background: only the damaged file downloaded again, matching its checksum', served.asked.map((a) => a.name))
  await letGo()
  ok((await post(kit)).status === 200, 'and it hears again')

  // Another speech model here (Whisper base): when Parakeet can't load, it writes the dictation,
  // and one line says so, with Download again and Fix (the page's); Parakeet is put right meanwhile.
  await kit.api('/settings', { speech: { model: 'whisper-base' } }, 'PATCH')
  await kit.api('/voice/setup', {})
  await until(async () => (await kit.api('/voice')).ready, 15000)
  await kit.api('/settings', { speech: { model: 'parakeet-v3' } }, 'PATCH')
  await post(kit)
  await letGo()
  const fd2 = fs.openSync(enc, 'r+')
  fs.writeSync(fd2, Buffer.from('DAMAGED'), 0, 7, 0)
  fs.closeSync(fd2)
  r = await post(kit)
  ok(r.status === 200 && r.engine === 'Whisper base' && r.text && r.note === 'Parakeet couldn\'t load here, so this used Whisper base. Parakeet is downloading again.' && r.fellBack?.from === 'parakeet-v3' && r.fellBack.files && NO_NODE(r), 'Parakeet damaged with Whisper base here: Whisper base writes the dictation, and one line says so', r)
  ok(!!(await until(async () => (await kit.api('/voice')).model.have, 15000)), 'Parakeet put right in the background')
  await letGo()
  r = await post(kit)
  ok(r.status === 200 && r.engine === 'Parakeet' && !r.note, 'and the next dictation is Parakeet\'s again, with nothing to say', r)

  // The engine itself not starting, with Whisper base here too: it runs on the same engine, so it
  // can't stand in; with nothing else here, the error, in its words.
  await letGo()
  fs.writeFileSync(BREAK, 'start')
  r = await post(kit)
  ok(r.status === 502 && /^The speech engine couldn't start\. /.test(r.error || '') && !rawIn(r.error) && r.cause === 'fail.speech.engine' && NO_NODE(r) && /Whisper base couldn't stand in for Parakeet either/.test(serverLog(kit)) && /TypeError/.test(serverLog(kit)), 'the engine not starting and nothing else here: said in words with its cause, the error\'s own words in the log (Whisper base tried, on the same engine)', r)
  fs.rmSync(BREAK, { force: true })
  ok(!/hotword|Node\.js v\d+\.\d+\.\d+\s*$/m.test(serverLog(kit).split('\n').filter((l) => /^Speech to text/.test(l)).join('\n')), 'nothing in the log\'s lines about it is Node\'s last line or a name it listens for')
} catch (e) {
  ok(false, `the speech engine in the server crashed: ${e.stack}`)
  console.log(kit.log().slice(-2500))
} finally { kit.stop() }

// The Mac's own speech here (a stand-in for native/bridgespeech): it writes the dictation the engine
// couldn't, and says so and why.
if (IS_WIN) skip('the Mac\'s own speech standing in', 'its stand-in is a shell script')
else {
  const BREAK2 = path.join(OUT, 'kits', 'speech-start-mac-break.txt')
  fs.rmSync(BREAK2, { force: true })
  const mac = await startKit('speech-start-mac', {
    env: ({ bin }) => {
      const js = path.join(bin, 'speech.cjs')
      fs.writeFileSync(js, "const a = process.argv.slice(2); process.stdout.write(a[0] === 'status' ? JSON.stringify({ available: true, installed: true, locale: 'en-US' }) : 'Heard by the Mac.')")
      fs.writeFileSync(path.join(bin, 'speech'), `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`, { mode: 0o755 })
      return { ...served.env({ BRIDGE_SHERPA_BREAK: BREAK2, BRIDGE_ASR_IDLE_MS: '800', BRIDGE_ASR_RETRY_MS: '1500' })({ bin }), BRIDGE_SPEECH: path.join(bin, 'speech') }
    },
  })
  try {
    await mac.api('/setup', { name: 'Tester' })
    await mac.api('/voice/setup', {})
    await until(async () => { const v = await mac.api('/voice'); return v.ready && v.model.have }, 15000)
    let r = await post(mac)
    ok(r.status === 200 && r.engine === 'Parakeet', 'Parakeet here: it writes the dictation', r)
    await sleep(1300)
    fs.writeFileSync(BREAK2, 'start')
    r = await post(mac)
    ok(r.status === 200 && r.text === 'Heard by the Mac.' && r.note === 'Parakeet couldn\'t run here, so this used the Mac\'s own speech.' && r.fellBack?.to === 'the Mac\'s own speech' && /couldn't start\./.test(r.fellBack.why) && !rawIn(r.fellBack.why) && !r.fellBack.files, 'the engine stops as it starts: the Mac\'s own speech writes it instead, and one line says so (why kept for Fix)', r)
    ok(/Speech to text: Parakeet couldn't run here, so this used the Mac's own speech\. \(The speech engine couldn't start\./.test(mac.log()) && /stopped as it started .*TypeError/.test(mac.log()), 'and the log says so, and why')
  } catch (e) {
    ok(false, `the Mac's own speech standing in crashed: ${e.stack}`)
    console.log(mac.log().slice(-2000))
  } finally { mac.stop() }
  fs.rmSync(BREAK2, { force: true })
}

// A speech service picked for meetings (allowed there, its key saved): never used for a dictation by
// itself (it was allowed for meetings); when nothing on this computer can, offered, and sent to only
// once that's clicked (?via=). A stand-in for the service, on this computer.
{
  const asked = []
  const svc = http.createServer((req, res) => { asked.push(req.url); req.resume(); req.on('end', () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ text: 'Heard by the service.' })) }) })
  await new Promise((r) => svc.listen(0, '127.0.0.1', r))
  const BREAK3 = path.join(OUT, 'kits', 'speech-start-svc-break.txt')
  fs.rmSync(BREAK3, { force: true })
  const k = await startKit('speech-start-svc', { env: served.env({ BRIDGE_SHERPA_BREAK: BREAK3, BRIDGE_ASR_IDLE_MS: '800', OPENAI_API_KEY: 'sk-stand-in', OPENAI_BASE_URL: `http://127.0.0.1:${svc.address().port}/v1` }), config: { meetings: { engine: 'openai' } } })
  try {
    await k.api('/setup', { name: 'Tester' })
    await k.api('/voice/setup', {})
    await until(async () => (await k.api('/voice')).ready, 15000)
    let r = await post(k)
    ok(r.status === 200 && r.engine === 'Parakeet' && !asked.length, 'with a service picked for meetings, a dictation is still Parakeet\'s, on this computer', { r, asked })
    await sleep(1300)
    fs.writeFileSync(BREAK3, 'start')
    r = await post(k)
    ok(r.status === 502 && /^The speech engine couldn't start\. /.test(r.error || '') && r.offer?.id === 'openai' && r.offer.label === 'OpenAI' && !asked.length, 'nothing on this computer can: a dictation never goes to the service picked for meetings by itself; the real cause, and that service offered (Use OpenAI for this)', { r, asked })
    const via = async (id) => { const x = await fetch(`${k.url}/api/transcribe?via=${id}`, { method: 'POST', headers: { 'content-type': 'audio/wav' }, body: wav(1) }); return { status: x.status, ...(await x.json().catch(() => ({}))) } }
    r = await via('openai')
    ok(r.status === 200 && r.text === 'Heard by the service.' && asked.filter((u) => /\/v1\/audio\/transcriptions$/.test(u)).length === 1, 'clicked: sent to it, this once', { r, asked })
    r = await via('groq')
    ok(r.status === 409 && asked.length === 1, 'a service not picked for meetings: refused, nothing sent', { r, asked })
  } catch (e) {
    ok(false, `the service standing in crashed: ${e.stack}`)
    console.log(k.log().slice(-2000))
  } finally { k.stop(); svc.close(); fs.rmSync(BREAK3, { force: true }) }
}

fs.rmSync(BREAK, { force: true })
served.stop()
process.exit(done().fail ? 1 : 0)
