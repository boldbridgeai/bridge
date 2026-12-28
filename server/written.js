// What an agent started in a folder already reads: its CLAUDE.md, AGENTS.md and the rest of its
// instructions, what those bring in (@a/file.md), your own for every project (~/.claude/CLAUDE.md,
// ~/.codex/AGENTS.md), and what Claude Code remembers of the folder. Insights asks before it says you
// keep telling agents something (findings.js): a rule that's written down there already is no news.
// Read, never changed, and nothing of it is kept.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { mayLook } from './projects.js'

const HOME = os.homedir()
const MOST = 256 * 1024 // of one file
const FILES = 60 // files, all told

const IN_FOLDER = ['CLAUDE.md', 'CLAUDE.local.md', '.claude/CLAUDE.md', 'AGENTS.md', 'AGENTS.override.md', 'GEMINI.md']
const FOR_ALL = ['.claude/CLAUDE.md', '.codex/AGENTS.md', '.codex/AGENTS.override.md', '.gemini/GEMINI.md']
const text = async (f) => {
  const fh = await fs.promises.open(f, 'r').catch(() => null)
  if (!fh) return null
  try {
    if (!(await fh.stat()).isFile()) return null
    const buf = Buffer.alloc(MOST)
    const { bytesRead } = await fh.read(buf, 0, MOST, 0)
    return buf.toString('utf8', 0, bytesRead)
  } catch { return null } finally { await fh.close() }
}
const notes = async (dir) => (await fs.promises.readdir(dir).catch(() => [])).filter((x) => /\.mdc?$/i.test(x)).sort().slice(0, 30).map((x) => path.join(dir, x))

// dir: a project's folder, or null for what every project has. -> the texts, or null when the folder is one
// macOS would ask you about first (projects.js mayLook): not known, then.
export async function written(dir = null) {
  if (dir && !mayLook(dir)) return null
  const todo = [
    ...FOR_ALL.map((x) => path.join(HOME, x)),
    ...await notes(path.join(HOME, '.claude', 'rules')),
    ...(dir ? [
      ...IN_FOLDER.map((x) => path.join(dir, x)),
      ...await notes(path.join(dir, '.claude', 'rules')),
      ...await notes(path.join(dir, '.cursor', 'rules')),
      ...await notes(path.join(HOME, '.claude', 'projects', dir.replace(/[^a-zA-Z0-9]/g, '-'), 'memory')),
    ] : []),
  ]
  const seen = new Set()
  const out = []
  while (todo.length && seen.size < FILES) {
    const named = path.resolve(todo.shift())
    // (One that's a link is where it leads: into Documents, say, which macOS asks about.)
    const f = await fs.promises.realpath(named).catch(() => null)
    if (!f || seen.has(f) || !mayLook(f)) continue
    seen.add(f)
    const x = await text(f)
    if (x === null) continue
    out.push(x)
    for (const m of x.matchAll(/(?:^|\s)@((?:~\/|\.{0,2}\/)?[\w./-]+\.mdc?)\b/g)) todo.push(m[1].startsWith('~/') ? path.join(HOME, m[1].slice(2)) : path.resolve(path.dirname(named), m[1]))
  }
  return out
}

// ---------- Whether it says so already ----------
// Near enough: the words that carry it (not "always", "please" or "before"), whatever their ending, most of
// them in one sentence there, and both telling to do it or both telling not to.
const LIGHT = new Set('a an and any anything are as at be been before after by can could do does each every everything everywhere for from have if in into is it its just make sure must need of on only or our out please remember should so that the their them then there these they this those to too us use used using we when whenever where which while will with would you your always time ever i me my now'.split(' '))
const NOT = /^(?:no|not|never|none|without|avoid|stop|don'?t|dont|can'?t|cannot|mustn'?t|shouldn'?t|won'?t|isn'?t)$/
const stem = (w) => { const s = w.replace(/'s$/, ''); return (s.length > 4 ? s.replace(/ies$/, 'y').replace(/(?:ing|ed|es|s)$/, '').replace(/([bdgkmnprt])\1$/, '$1') : s.replace(/(?<=..)s$/, '')).replace(/(?<=..)e$/, '') }
export function gist(s) {
  const words = String(s).toLowerCase().replace(/[’]/g, '\'').match(/[\p{L}\p{N}][\p{L}\p{N}'_./-]*/gu)?.map((w) => w.replace(/[._/'-]+$/, '')) || []
  return { not: words.some((w) => NOT.test(w)), words: new Set(words.filter((w) => !NOT.test(w) && !LIGHT.has(w)).map(stem)) }
}
// texts, each a sentence's gist. (A long line of a table or a list is as many as its stops make it.)
export const sentences = (texts) => (texts || []).flatMap((x) => String(x).split(/(?<=[.!?;:])\s+|\n+/)).filter((x) => x.length > 5 && x.length < 600).map(gist).filter((g) => g.words.size && g.words.size <= 40)
const shared = (a, b) => { let n = 0; for (const w of a) if (b.has(w)) n++; return n }
export function says(list, rule) {
  const r = gist(rule)
  if (!r.words.size) return false
  return list.some((g) => { const n = shared(r.words, g.words); return g.not === r.not && n >= Math.min(2, r.words.size) && n / r.words.size >= 0.6 && n / Math.min(r.words.size, g.words.size) >= 0.8 })
}
// A question's answer: most of what it asks about and the answer, in one sentence. (To a yes or a no, what
// it asks about is all there is to find.)
export function answers(list, q, a) {
  const [x, y] = [gist(q).words, /^\W*(?:yes|no|ok|okay|sure|yep|nope)\b/i.test(a) ? new Set() : gist(a).words]
  for (const w of y) x.delete(w)
  if (!x.size) return false
  return list.some((g) => { const n = shared(x, g.words); return n >= Math.min(2, x.size) && n / x.size >= (y.size ? 0.6 : 0.8) && [...y].every((w) => g.words.has(w)) })
}
