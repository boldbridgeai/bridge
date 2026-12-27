// What this computer is, so Bridge AI offers only what can run on it (speech engines and models,
// for now): the OS and its version, the chip, an Intel build running under Rosetta on an Apple
// Silicon Mac, the C library's version on Linux, its memory, whether it's a container, and free
// space where models go. Read once without asking anything that could bring up a prompt, and in
// the background (a version from sw_vers, Rosetta from sysctl); free space is read each time.
// BRIDGE_MACHINE (tests): JSON laid over what's found here, to stand in for another computer, e.g.
// {"platform":"linux","arch":"x64","glibc":"2.31"}.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'

const out = (cmd, args) => new Promise((resolve) => execFile(cmd, args, { timeout: 5000, windowsHide: true }, (err, so) => resolve(err ? '' : String(so).trim())))

// macOS from Darwin's version, when sw_vers can't say: Darwin 22 to 24 were macOS 13 to 15, then
// macOS jumped to 26 (Darwin 25). Near enough for what it's used for.
const fromDarwin = (r) => { const n = Number(String(r).split('.')[0]); return n >= 25 ? `${Math.max(26, n)}.0` : n >= 20 ? `${n - 9}.0` : null }

// The processor's name as people know it: "Intel Core i7-1185G7", not "11th Gen Intel(R) Core(TM)
// i7-1185G7 @ 3.00GHz".
export const chipName = (s) => String(s || '').replace(/\((R|TM|C)\)/gi, '').replace(/\s*@.*$/, '').replace(/^\d+th Gen\s+/i, '').replace(/\s+(CPU|Processor|\d+-Core Processor|with Radeon.*)$/i, '').replace(/\s+/g, ' ').trim().slice(0, 60) || null

let found = null
async function detect() {
  const platform = process.platform
  const arch = process.arch
  const m = { platform, arch, os: null, glibc: null, rosetta: false, emulated: false, docker: false, memGB: Math.round(os.totalmem() / 1e8) / 10, cores: os.cpus().length, cpu: chipName(os.cpus()[0]?.model) }
  if (platform === 'darwin') {
    m.os = (await out('sw_vers', ['-productVersion'])) || fromDarwin(os.release())
    // The Intel build on an Apple Silicon Mac: its x64 code runs under Rosetta.
    if (arch === 'x64') m.rosetta = (await out('sysctl', ['-n', 'sysctl.proc_translated'])) === '1'
  } else if (platform === 'linux') {
    m.os = os.release()
    // glibc's version as Node itself sees it; none on a Linux built on another C library (Alpine's musl).
    try { m.glibc = process.report?.getReport?.()?.header?.glibcVersionRuntime || null } catch { /* unknown */ }
    m.docker = !!process.env.BRIDGE_DOCKER || await fs.promises.access('/.dockerenv').then(() => true, () => false)
  } else if (platform === 'win32') {
    m.os = os.release()
    // The x64 app on a Windows Arm computer, under Windows 11's emulation.
    m.emulated = arch === 'x64' && /\bARM/i.test(process.env.PROCESSOR_IDENTIFIER || '')
  }
  let over = {}
  try { over = JSON.parse(process.env.BRIDGE_MACHINE || '{}') } catch { /* ignored */ }
  return { ...m, ...over }
}
export const machine = () => (found ||= detect())

// Free bytes on the disk that holds dir (where the models go), or null when it can't be read.
// BRIDGE_MACHINE's freeMB stands in for it in tests.
export async function freeBytes(dir) {
  try { const mb = JSON.parse(process.env.BRIDGE_MACHINE || '{}').freeMB; if (mb != null) return mb * 1e6 } catch { /* ignored */ }
  // The models folder may not be there yet: the nearest folder above it that is.
  for (let d = path.resolve(dir), up; d !== up; up = d, d = path.dirname(d)) {
    try { const s = await fs.promises.statfs(d); return s.bavail * s.bsize } catch (e) { if (e.code !== 'ENOENT') return null }
  }
  return null
}

// Memory free for something new without taking it from what's open, in GB, or null when it can't be
// read: what nothing uses, and what the system keeps only until something needs it (files it read).
// Asked before a large model is loaded (llm.js). BRIDGE_MACHINE's freeMemGB stands in for it in
// tests; for another computer stood in for, it isn't known.
export async function freeMemory() {
  let over = {}
  try { over = JSON.parse(process.env.BRIDGE_MACHINE || '{}') } catch { /* ignored */ }
  if (over.freeMemGB != null) return over.freeMemGB
  if (over.memGB != null || over.platform) return null
  if (process.platform === 'darwin') {
    const said = await out('vm_stat', [])
    const page = Number(/page size of (\d+) bytes/.exec(said)?.[1])
    const pages = (name) => Number(new RegExp(`^${name}:\\s+(\\d+)`, 'm').exec(said)?.[1]) || 0
    return page ? Math.round(((pages('Pages free') + pages('File-backed pages') + pages('Pages purgeable')) * page) / 1e8) / 10 : null
  }
  if (process.platform === 'linux') {
    const kb = Number(/^MemAvailable:\s+(\d+) kB/m.exec(await fs.promises.readFile('/proc/meminfo', 'utf8').catch(() => ''))?.[1])
    return kb ? Math.round(kb / 1e5) / 10 : null
  }
  return Math.round(os.freemem() / 1e8) / 10
}

// "2.31" < "2.32", "13.7" >= "13": versions compared number by number.
export function atLeast(have, want) {
  if (!have) return false
  const a = String(have).split('.').map(Number)
  const b = String(want).split('.').map(Number)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] || 0
    const y = b[i] || 0
    if (x !== y) return x > y
  }
  return true
}
