// What a test starts, ended with it, however it ends. A test's server, its terminal host (which
// outlives a server on purpose), their agents and the stand-ins all run on when the test that started
// them is gone: on 22 December about 500 of them filled a Mac's memory until no browser could start.
//
// Each run (test/run.mjs, or a suite run by itself) keeps a record in a folder of yours that every
// clone and every runner on this account shares: itself, and each program its suites started, as pid
// and start time. A program is written down only when it's seen below a suite, its parents followed up
// from it, so nothing else is ever in a record. Once its parent has ended nothing says whose it was,
// so it's written down before then: each second, as the harness starts one, and as a suite ends.
//   A suite ended: what its record names, and what's below those now, is ended.
//   A run that was itself killed: the next run (sweep) finds its record. While the run's own process
//   is there, it's left alone, whichever clone or runner it's in.
// Only a pid whose start time is still the one written down is signalled: a pid given to another
// program since has another start. Never told by a name or a command line, nor by the environment (a
// Mac shows no other program's once it has set its title, as the terminal host does).
// Not on Windows: it gives a pid out again at once, and nothing here has been tried there. A suite's
// own clean-up is all there is.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const IS_MAC = process.platform === 'darwin'
export const CAN = IS_MAC || process.platform === 'linux'
// (As they are now: a suite can stand in for process.kill, or move the clock.)
const kill = process.kill.bind(process)
const now = performance.now.bind(performance)
const nap = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
const read = (f) => { try { return fs.readFileSync(f, 'utf8') } catch { return '' } }

// Linux keeps 15 characters of a program's name (or of the title it gave itself): the whole of one that
// long, from its command line, whose first part is its title or its file.
export const wholeName = (name, cmdline) => {
  if (name.length < 15) return name
  const first = String(cmdline).split('\0')[0]
  return [first, path.basename(first)].find((x) => x.startsWith(name)) || name
}
// Your programs running now: pid -> { pid, ppid, start, at, name }. start: when it started, as the
// system has it, which never changes while it runs; at: the same, to compare. null when it can't be
// read (then nothing is ended).
export function programs() {
  const all = new Map()
  const me = process.getuid()
  try {
    if (IS_MAC) {
      const r = spawnSync('/bin/ps', ['-axo', 'pid=,ppid=,uid=,stat=,lstart=,comm='], { encoding: 'utf8', maxBuffer: 1 << 26, timeout: 20000, env: { TZ: 'UTC0', LC_ALL: 'C' } })
      if (r.status !== 0) return null
      for (const l of r.stdout.split('\n')) {
        const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+\w{3} (\w{3} [ \d]\d \d\d:\d\d:\d\d \d{4})\s+(.*?)\s*$/.exec(l)
        if (!m || Number(m[3]) !== me || m[4].startsWith('Z')) continue
        const at = Date.parse(`${m[5]} UTC`) / 1000
        if (at > 0) all.set(Number(m[1]), { pid: Number(m[1]), ppid: Number(m[2]), start: String(at), at, name: path.basename(m[6]) })
      }
    } else {
      // (Since boot, in hundredths of a second, so with which boot it was.)
      const boot = read('/proc/sys/kernel/random/boot_id').slice(0, 8)
      if (!boot) return null
      for (const d of fs.readdirSync('/proc')) {
        if (!/^\d+$/.test(d)) continue
        try {
          if (fs.statSync(`/proc/${d}`).uid !== me) continue
          const stat = fs.readFileSync(`/proc/${d}/stat`, 'utf8')
          const [state, ppid, ...f] = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
          if (state === 'Z' || !/^\d+$/.test(f[17])) continue
          all.set(Number(d), { pid: Number(d), ppid: Number(ppid), start: `${boot}-${f[17]}`, at: Number(f[17]), name: wholeName(stat.slice(stat.indexOf('(') + 1, stat.lastIndexOf(')')), read(`/proc/${d}/cmdline`)) })
        } catch { /* ended meanwhile */ }
      }
    }
  } catch { return null }
  return all.has(process.pid) ? all : null
}

const keyOf = (p) => `${p.pid} ${p.start}`
// known, with every program now below one of them.
function follow(known, all) {
  for (let more = true; more;) {
    more = false
    for (const p of all.values()) {
      const parent = all.get(p.ppid)
      if (!parent || p.at < parent.at || !known.has(keyOf(parent)) || known.has(keyOf(p))) continue
      known.add(keyOf(p))
      more = true
    }
  }
}
// Ends every program in known, and what's below them: a moment to go by themselves (grace), asked
// (SIGTERM: a terminal host ends its terminals), then made to. Each is looked up again just before.
// The ones that had to be ended: their names.
function end(known, { grace = 1500, ask = 2000 } = {}) {
  const asked = new Map() // -> when
  const names = new Map()
  const t0 = now()
  while (now() - t0 < grace + ask + 5000) {
    const all = programs()
    if (!all) break
    follow(known, all)
    // Never this process or what it runs in.
    const above = new Set()
    for (let p = all.get(process.pid); p && !above.has(p.pid); p = all.get(p.ppid)) above.add(p.pid)
    const left = [...all.values()].filter((p) => p.pid > 1 && !above.has(p.pid) && known.has(keyOf(p)))
    if (!left.length) break
    if (now() - t0 >= grace) {
      for (const p of left) {
        const k = keyOf(p)
        const since = asked.has(k) ? now() - asked.get(k) : -1
        if (since >= 0 && since < ask) continue
        if (since < 0) { asked.set(k, now()); names.set(k, p.name) }
        try { kill(p.pid, since < 0 ? 'SIGTERM' : 'SIGKILL') } catch { /* gone */ }
      }
    }
    nap(100)
  }
  return [...names.values()]
}

// Where the records are: the folder macOS gives each account for its temporary files, whatever
// TMPDIR says, or /tmp; only you can open it. null when it can't be had (nothing is kept, then).
// (BRIDGE_TEST_RUNS: another folder, for this file's own test, whose killed runs no other run ends.)
let place
function records() {
  if (place !== undefined) return place
  place = null
  try {
    const own = IS_MAC ? spawnSync('/usr/bin/getconf', ['DARWIN_USER_TEMP_DIR'], { encoding: 'utf8' }).stdout.trim() : '/tmp'
    const dir = process.env.BRIDGE_TEST_RUNS || path.join(own || os.tmpdir(), `bridge-test-runs-${process.getuid()}`)
    try { fs.mkdirSync(dir, { mode: 0o700 }) } catch (e) { if (e.code !== 'EEXIST') throw e }
    const st = fs.lstatSync(dir)
    if (st.isDirectory() && st.uid === process.getuid() && !(st.mode & 0o077)) place = dir
  } catch { /* none */ }
  return place
}
const knownIn = (file) => read(file).split('\n').filter((l) => /^\d+ [\w-]+$/.test(l))

// One suite's programs, in a file of the run's.
function trackIn(file) {
  const known = new Set()
  const load = () => { for (const k of knownIn(file)) known.add(k) }
  const change = (fn) => {
    load()
    const had = new Set(known)
    fn()
    const more = [...known].filter((k) => !had.has(k))
    // (Not made again once the run has ended and taken its folder.)
    if (more.length) try { fs.appendFileSync(file, `${more.join('\n')}\n`, { flag: fs.constants.O_APPEND | fs.constants.O_WRONLY }) } catch { /* the run has ended */ }
  }
  return {
    file,
    // pid, a child just started, and what's below what's known.
    look(pid = null, all = programs()) {
      if (all) change(() => { const p = all.get(pid); if (p) known.add(keyOf(p)); follow(known, all) })
    },
    // What's below pid, but not itself (a suite, for itself).
    below(pid, all = programs()) {
      const me = all?.get(pid)
      if (me) change(() => { const it = keyOf(me); const had = known.has(it); known.add(it); follow(known, all); if (!had) known.delete(it) })
    },
    end(o) { load(); return end(known, o) },
  }
}

// A run, this process its owner. track(): for one suite; close(): all of them ended.
export function startRun() {
  const all = CAN && records() ? programs() : null
  if (!all) return null
  const dir = path.join(records(), `${process.pid}-${crypto.randomBytes(6).toString('hex')}`)
  try {
    fs.mkdirSync(dir, { mode: 0o700 })
    fs.writeFileSync(path.join(dir, 'run'), keyOf(all.get(process.pid)))
  } catch { return null }
  let n = 0
  return {
    track() { const file = path.join(dir, `${++n}.programs`); try { fs.writeFileSync(file, '') } catch { /* not kept */ } return trackIn(file) },
    close() { fs.rmSync(dir, { recursive: true, force: true }) },
  }
}

// What the runs that are gone left behind, ended: their names. A run still going is left alone.
export function sweep() {
  const all = CAN && records() ? programs() : null
  if (!all) return []
  const running = new Set([...all.values()].map(keyOf))
  const known = new Set()
  const gone = []
  for (const d of fs.readdirSync(records())) {
    const dir = path.join(records(), d)
    const run = read(path.join(dir, 'run'))
    // (One with no owner written yet is just starting.)
    if (!/^\d+ [\w-]+$/.test(run) || running.has(run)) continue
    gone.push(dir)
    try { for (const f of fs.readdirSync(dir)) if (f.endsWith('.programs')) for (const k of knownIn(path.join(dir, f))) known.add(k) } catch { /* another run took it */ }
  }
  const ended = known.size ? end(known, { grace: 0 }) : []
  for (const dir of gone) fs.rmSync(dir, { recursive: true, force: true })
  return ended
}

// "3 node, 1 Bridge AI terminal host"
export const tally = (names) => Object.entries(names.reduce((o, n) => ({ ...o, [n]: (o[n] || 0) + 1 }), {})).map(([n, k]) => `${k} ${n}`).join(', ')

// This computer, in a line: its memory, its swap and how many programs you have running.
export function computer() {
  const gb = (n) => `${(n / 2 ** 30).toFixed(1)} GB`
  const parts = [`${gb(os.totalmem())} of memory`]
  if (IS_MAC) {
    const m = /total = ([\d.]+)M\s+used = ([\d.]+)M/.exec(spawnSync('/usr/sbin/sysctl', ['-n', 'vm.swapusage'], { encoding: 'utf8' }).stdout || '')
    if (Number(m?.[1])) parts.push(`${gb(m[2] * 2 ** 20)} of ${gb(m[1] * 2 ** 20)} swap used`)
  }
  const n = CAN && programs()?.size
  if (n) parts.push(`${n} programs running`)
  return parts.join(', ')
}

// The suite's side, as the harness loads: what this process starts, written down. started(child): one
// the harness has just started. Run by test/run.mjs, which ends them (BRIDGE_TEST_RECORD: its pid and
// this suite's file); run by itself, this process is the run, and ends them as it exits.
export function watchSuite() {
  if (!CAN) return () => {}
  const [, owner, file] = /^(\d+):(.+)$/.exec(process.env.BRIDGE_TEST_RECORD || '') || []
  const run = file ? null : startRun()
  const track = file ? trackIn(file) : run?.track()
  if (!track) return () => {}
  const look = () => track.below(process.pid)
  // (Each second it's the runner that looks, while there is one.)
  setInterval(() => { if (process.ppid !== Number(owner)) look() }, 1000).unref()
  if (run) {
    process.env.BRIDGE_TEST_RECORD = `${process.pid}:${track.file}`
    // (One with its own way to stop, or its browser's, stops that way.)
    for (const [sig, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) process.on(sig, () => { if (process.listenerCount(sig) === 1) process.exit(code) })
    sweep()
  }
  process.on('exit', () => {
    look()
    if (!run) return
    const left = track.end()
    if (left.length) console.log(`Ended what was left running: ${tally(left)}`)
    run.close()
  })
  return (child) => { if (child?.pid) track.look(child.pid) }
}
