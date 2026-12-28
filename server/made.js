// What agents finished, read from the steps in their own logs (insights.js reads them once, a line at a
// time): the commits they made, the pull requests they opened and merged, and the files they changed.
// Only what a step's own result shows: a commit by the line git prints for it, a pull request by the
// address GitHub gave back. One that can't be told for sure isn't counted, so each is at least that many.
//
// Kept as short codes with when they were (five minutes, usagesplit.js STEP_MS), never a file's name, a
// branch, a title or a repository: { c: commits, o: opened, m: merged } and touched, the files.
import crypto from 'node:crypto'

const code = (s) => crypto.createHash('sha1').update(String(s)).digest('base64url').slice(0, 10)
const HOUR = 12 // five minutes in one

export const nothing = () => ({ c: {}, o: {}, m: {} })

// A shell line without the text it only passes on (a here-document's body), so what a commit message or
// a file being written says isn't read as something that was run.
const run = (cmd) => cmd.replace(/<<-?\s*(['"\\]?)(\w+)\1([^\n]*)\n[\s\S]*?\n[ \t]*\2(?=\s|\)|$)/g, '<<$2$3')
const START = String.raw`(?:^|[;&|\n({]|\b(?:then|do|else)\b)\s*(?:[A-Za-z_]\w*=(?:"[^"]*"|'[^']*'|\S*)\s+)*`
const COMMIT = new RegExp(String.raw`${START}git(?:\s+-[Cc]\s+(?:"[^"]*"|'[^']*'|\S+))*\s+commit\b`)
const OPEN = new RegExp(String.raw`${START}gh\s+pr\s+create\b`, 'g')
const MERGE = new RegExp(String.raw`${START}gh\s+pr\s+merge\b([^;&|\n]*)`, 'g')
const NOT_COMMITTED = /nothing (?:added )?to commit|no changes added|\b(?:fatal|error):|hook\b.*\b(?:failed|exited)|aborting commit|running in (?:the )?background/i
const NOT_MERGED = /merge queue|automatically merged|already merged|not mergeable|failed to|graphql|running in (?:the )?background/i

// Whether a command is worth keeping until its result comes.
export const telling = (cmd) => typeof cmd === 'string' && cmd.length < 60_000 && /\bcommit\b|\bgh\s+pr\s+(?:create|merge)\b/.test(cmd)
// What a command that worked finished: [kind, code] each. id: the step's own, for one git said nothing of.
export function finished(cmd, output, id) {
  if (!telling(cmd)) return []
  const c = run(cmd)
  const out = String(output || '')
  const got = []
  if (COMMIT.test(c) && !/--(?:amend|dry-run)\b/.test(c)) {
    const said = [...out.matchAll(/^\s*\[[^\]\n]+ ([0-9a-f]{7,40})\] /gm)].map((x) => x[1].slice(0, 7))
    if (said.length) for (const x of said) got.push(['c', x])
    else if (!NOT_COMMITTED.test(out) && (/\scommit\b[^\n;&|]*\s(?:--quiet|-[a-z]*q[a-z]*)\b/.test(c) || /^\s*\d+ files? changed/m.test(out))) got.push(['c', `~${code(id)}`])
  }
  const opens = c.match(OPEN)?.length || 0
  if (opens && !/--dry-run\b/.test(c) && !/already exists/i.test(out) && !(c.includes('||') && /gh\s+pr\s+(?:view|list|edit)/.test(c))) {
    const urls = [...new Set(out.match(/https?:\/\/[^\s"'<>]+\/pull\/\d+/g) || [])]
    for (const u of urls.slice(-opens)) got.push(['o', code(u)])
  }
  for (const m of c.matchAll(MERGE)) {
    if (/--(?:disable-)?auto\b/.test(m[1]) || NOT_MERGED.test(out)) continue
    // (With something run after it whatever happened, only GitHub's own word that it merged.)
    const sure = /merged pull request/i.test(out) || !/;|\n|\|/.test(c.slice(m.index + m[0].length).trim())
    if (sure) got.push(['m', /(?:^|\s|\/pull\/)#?(\d+)(?=\s|$)/.exec(m[1])?.[1] ? `#${/(?:^|\s|\/pull\/)#?(\d+)(?=\s|$)/.exec(m[1])[1]}` : `~${code(id)}`])
  }
  return got
}
// The same through GitHub's own tools (MCP): the tool's name and what it answered.
export function tooled(name, output, id) {
  const out = String(output || '')
  if (/create_pull_request$/.test(name)) { const u = /https?:\/\/[^\s"'<>\\]+\/pull\/\d+/.exec(out); return u ? [['o', code(u[0])]] : [] }
  if (/merge_pull_request$/.test(name)) return /"merged\\?":\s*true|successfully merged/i.test(out) ? [['m', `~${code(id)}`]] : []
  return []
}
export const tool = (name) => /(?:create|merge)_pull_request$/.test(String(name || ''))

// A file changed at a time: once an hour at most, so a day's or a week's files can be counted later.
// One in the conversation's own folder goes by its place in it, so the same file changed in two copies
// of a project (each agent on its own branch) is one file.
export function touch(s, file, slot) {
  if (!Number.isFinite(slot)) return
  const f = String(file).replace(/\\/g, '/'), cwd = s.cwd ? String(s.cwd).replace(/\\/g, '/').replace(/\/$/, '') : null
  const k = !/^(?:\/|[A-Za-z]:\/)/.test(f) ? `.${code(f.replace(/^\.\//, ''))}` : cwd && f.startsWith(`${cwd}/`) ? `.${code(f.slice(cwd.length + 1))}` : code(f)
  const at = Object.hasOwn(s.touched, k) ? s.touched[k] : (s.touched[k] = [])
  if (!at.some((b) => Math.floor(b / HOUR) === Math.floor(slot / HOUR))) at.push(slot)
}

// Everything finished in some days, over every conversation: each counted once, however many logs it's
// in. starts: the first five minutes of each day, and of the day after the last; folderOf: a folder's
// project. null: some were read by an older Bridge AI, so it isn't known yet.
// -> { opened, merged, commits, stopped: each by day, files, places: folder -> [opened, merged,
// commits, files, stopped] }. stopped: how often you stopped an agent or turned down what it asked to do.
export function doneIn(sessions, starts, folderOf) {
  if (sessions.some((s) => !s.fromBridge && !s.made)) return null
  const n = starts.length - 1
  const dayAt = (b) => { if (b < starts[0] || b >= starts[n]) return -1; let i = n - 1; while (b < starts[i]) i--; return i }
  const out = { opened: Array(n).fill(0), merged: Array(n).fill(0), commits: Array(n).fill(0), stopped: Array(n).fill(0), files: 0, places: {} }
  const KINDS = [['o', 'opened', 0], ['m', 'merged', 1], ['c', 'commits', 2]]
  const seen = new Set()
  const files = new Set()
  for (const s of sessions) {
    if (!s.made) continue
    const place = folderOf(s.cwd) || ''
    const add = (i, by) => { (out.places[place] ||= [0, 0, 0, 0, 0])[i] += by }
    for (const [k, name, i] of KINDS) for (const [id, b] of Object.entries(s.made[k] || {})) {
      const key = `${k}${id.startsWith('#') ? place : ''}${id}`
      const d = dayAt(b)
      if (d < 0 || seen.has(key)) continue
      seen.add(key)
      out[name][d]++
      add(i, 1)
    }
    for (const [f, at] of Object.entries(s.touched || {})) {
      const key = f.startsWith('.') ? `${place}${f}` : f
      if (files.has(key) || !at.some((b) => dayAt(b) >= 0)) continue
      files.add(key)
      add(3, 1)
    }
    for (const [b, v] of Object.entries(s.halted || {})) { const d = dayAt(Number(b)); if (d >= 0) { out.stopped[d] += v; add(4, v) } }
  }
  out.files = files.size
  return out
}
const sum = (x) => x.reduce((a, b) => a + b, 0)
// Its totals alone.
export const totals = (d) => d && { opened: sum(d.opened), merged: sum(d.merged), commits: sum(d.commits), files: d.files, stopped: sum(d.stopped) }
