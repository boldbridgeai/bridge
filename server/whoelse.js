// Who else on this computer could change a file that decides what's trusted (your network's certificates:
// netcerts.js), by writing it, or by swapping it, a link that leads to it, or any folder above either for
// one of their own (a folder like /tmp too, where anyone can put things).
//   whoElse(file)   null when only you and this computer's administrators can; { why: 'others' } when
//                   someone else can write the file, { why: 'above', at } a folder on the way to it (at),
//                   { why: 'unreadable' } when it can't be told. On Windows it isn't looked at (null).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const MAC = process.platform === 'darwin'
const no = (why, at = null) => Object.assign(new Error(why), { why, at })

const ls = (paths) => execFileSync('/bin/ls', [MAC ? '-lde' : '-ld', ...paths], { encoding: 'utf8', timeout: 5000, env: { LC_ALL: 'C' } }).split('\n')
// A Mac's own access rules, beside the usual ones (ls -e): one that lets someone else write.
const WRITES = /(^|,)(write|append|delete|delete_child|add_file|add_subdirectory|writeattr|writeextattr|writesecurity|chown)(,|$)/
function ruleFor(lines) {
  const mine = new Set([`user:${os.userInfo().username}`, 'user:root', 'group:admin', 'group:wheel'])
  return lines.some((l) => { const m = /^ *\d+: (.+?)(?: inherited)? allow (\S+)$/.exec(l); return !!m && !mine.has(m[1]) && WRITES.test(m[2]) })
}
// Linux: whether you're the only one in a group (many systems give each person one of their own, and
// make their files writable by it), with no rule for someone else on that file.
function yoursAlone(gid, p) {
  try {
    const me = os.userInfo().username
    const rows = (f) => fs.readFileSync(f, 'utf8').split('\n').map((l) => l.split(':'))
    const g = rows('/etc/group').find((r) => Number(r[2]) === gid && r[2])
    return !!g && gid === process.getgid() && (g[3] || '').split(',').every((n) => !n || n === me) && !rows('/etc/passwd').some((r) => r[3] && Number(r[3]) === gid && r[0] !== me) && !/^\S{10}\+/.test(ls([p])[0])
  } catch { return false }
}
function others(st, p) {
  if (st.uid !== 0 && st.uid !== process.getuid()) return true
  if (st.mode & 0o002) return true
  if (!(st.mode & 0o020)) return false
  // (A Mac's folders that its administrators share, Homebrew's say.)
  if (MAC) return !(st.isDirectory() && (st.gid === 0 || st.gid === 80))
  return !yoursAlone(st.gid, p)
}
export function whoElse(file) {
  if (process.platform === 'win32') return null
  try { look(file); return null } catch (e) { return { why: e.why || 'unreadable', at: e.at || null } }
}
// Each folder on the path, each link's, the file.
function look(file) {
  const seen = new Set()
  const folder = (dir) => { if (!seen.has(dir)) { if (others(fs.lstatSync(dir), dir)) throw no('above', dir); seen.add(dir) } }
  let at = '/'
  let rest = file.split('/').filter((x) => x && x !== '.')
  folder(at)
  for (let links = 0; rest.length;) {
    const name = rest.shift()
    if (name === '..') { at = path.dirname(at); continue }
    const p = path.join(at, name)
    const st = fs.lstatSync(p)
    if (st.isSymbolicLink()) {
      if (++links > 40) throw no('unreadable')
      const to = fs.readlinkSync(p)
      if (to.startsWith('/')) at = '/'
      rest = [...to.split('/').filter((x) => x && x !== '.'), ...rest]
    } else if (st.isDirectory()) { folder(p); at = p } else {
      if (rest.length) throw no('unreadable')
      if (others(st, p)) throw no('others')
      if (MAC && ruleFor(ls([p]))) throw no('others')
    }
  }
  if (MAC) for (const dir of seen) if (ruleFor(ls([dir]))) throw no('above', dir)
}
