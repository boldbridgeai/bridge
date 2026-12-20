// Telling the terminal host (ptyhost.js) from another program given its pid after it ended, for a
// server that has only host.json's pid to go on (hostlink.js reach). What the system records as a
// process starts never changes while it runs, and a pid is never two programs' at once: the host
// writes its own start time down (host.json's started), read here as the server reads it later.
import fs from 'node:fs'
import { spawnSync } from 'node:child_process'

// How the host shows in ps and Activity Monitor (process.title).
export const TITLE = 'Bridge AI terminal host'

// pid's start as the system has it (start: on Linux, the clock ticks, hundredths of a second, from
// boot to its start; elsewhere ps's lstart, in UTC, to the second; at: that as a time, in ms), and what
// it's called. null when there's no such process, or it can't be read. Not on Windows (the host
// listens on a named pipe there, which no cleaner takes).
export function processOf(pid) {
  try {
    if (process.platform === 'linux') {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8')
      const start = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19] // field 22, after its name
      const boot = Number(/^btime (\d+)$/m.exec(fs.readFileSync('/proc/stat', 'utf8'))?.[1])
      const title = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0')[0]
      return /^\d+$/.test(start) && boot ? { start, at: boot * 1000 + Number(start) * 10, title } : null
    }
    const out = spawnSync('/bin/ps', ['-p', String(pid), '-o', 'lstart=', '-o', 'command='], { encoding: 'utf8', env: { TZ: 'UTC0', LC_ALL: 'C' }, timeout: 5000 }).stdout || ''
    const m = /^\s*(\w{3} \w{3} [ \d]\d \d\d:\d\d:\d\d \d{4})\s+(.*?)\s*$/.exec(out)
    return m ? { start: m[1], at: Date.parse(`${m[1]} UTC`), title: m[2] } : null
  } catch { return null }
}
