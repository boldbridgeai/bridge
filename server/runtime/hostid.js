// The terminal host's identity, as the server and the host (ptyhost.js) both work it out.
//   Its process: for a server that has only host.json's pid to go on (hostlink.js reach), told
//   apart from another program given that pid after it ended. What the system records as a process
//   starts never changes while it runs, and a pid is never two programs' at once: the host writes its
//   own start time down (host.json's started), read here as the server reads it later.
//   Its token: each side proves it holds it without sending it (hostlink.js connect).
import crypto from 'node:crypto'
import fs from 'node:fs'
import { execFile } from 'node:child_process'

// How the host shows in ps and Activity Monitor (process.title).
export const TITLE = 'Bridge AI terminal host'
// The longest path a Unix socket can have (a Mac's 104 bytes, its last a NUL; Linux's are 108). One
// longer isn't refused: it's cut short, so the socket ends up somewhere else.
export const SOCK_MAX = 103

// pid's start as the system has it (start: on Linux, the clock ticks, hundredths of a second, from
// boot to its start; elsewhere ps's lstart, in UTC, to the second; at: that as a time, in ms), and what
// it's called. null when there's no such process, or it can't be read. Not on Windows (the host
// listens on a named pipe there, which no cleaner takes).
export async function processOf(pid) {
  try {
    if (process.platform === 'linux') {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8')
      const start = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19] // field 22, after its name
      const boot = Number(/^btime (\d+)$/m.exec(fs.readFileSync('/proc/stat', 'utf8'))?.[1])
      const title = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0')[0]
      return /^\d+$/.test(start) && boot ? { start, at: boot * 1000 + Number(start) * 10, title } : null
    }
    const out = await new Promise((resolve) => execFile('/bin/ps', ['-p', String(pid), '-o', 'lstart=', '-o', 'command='], { encoding: 'utf8', env: { TZ: 'UTC0', LC_ALL: 'C' }, timeout: 5000 }, (e, stdout) => resolve(e ? '' : stdout)))
    const m = /^\s*(\w{3} \w{3} [ \d]\d \d\d:\d\d:\d\d \d{4})\s+(.*?)\s*$/.exec(out)
    return m ? { start: m[1], at: Date.parse(`${m[1]} UTC`), title: m[2] } : null
  } catch { return null }
}

// A side's proof that it holds the token: HMAC-SHA256 under it, over who's proving, the other side's
// nonce and then its own. Each proof covers a nonce the other side has just made, so none is any use
// again, and the host's and the server's can't stand in for each other.
export const NONCE = /^[0-9a-f]{64}$/
export const nonce = () => crypto.randomBytes(32).toString('hex')
export const proof = (token, who, theirs, mine) => crypto.createHmac('sha256', String(token)).update(`${who}\n${theirs}\n${mine}`).digest('hex')
// (Compared as bytes, their lengths first: a string as long but longer in bytes is simply not it.)
export const sameProof = (got, want) => {
  if (typeof got !== 'string') return false
  const a = Buffer.from(got)
  const b = Buffer.from(want)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}
// Which file is at p, as the system has it (its device and inode; a link as itself): the host writes
// its socket's in host.json, and a server talks only to the socket that's there (hostlink.js ours).
// Throws when there's none.
export const idAt = (p) => { const st = fs.lstatSync(p, { bigint: true }); return `${st.dev}:${st.ino}` }
