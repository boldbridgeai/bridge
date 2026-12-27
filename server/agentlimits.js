// What the person's own settings keep an agent from, for a subagent to be kept from too
// (multisubagent.js), so asking one never gets an agent past them: the rules of the agent that asks
// and of the one that works, whichever each is. Only ever narrows: allow rules aren't read here, nor
// what carves something out of a rule (!path), and where two readings of a rule differ, both hold.
//
//   Claude Code      deny and ask rules (nobody is asked in a subagent, so an ask is a no): your
//                    settings.json, the folder's (.claude/settings.json and settings.local.json, there
//                    or in a folder around it; in a worktree, the main checkout's settings.local.json
//                    too, where Claude Code keeps it) and your organization's file.
//                    code.claude.com/docs/en/permissions
//   Antigravity CLI  the same two lists in its settings.json. antigravity.google/docs/cli/permissions
//   Codex            permissions of your own can't be read into these, so it's refused with them,
//                    yours or the folder's (.codex/config.toml).
//
// A folder's own files may be the agent's to write, so they're read as anything of its is: a plain
// file, no bigger than settings are, never waited on; so many rules, each so long; and compared by
// steps that take no longer than what's compared is long, never by a regular expression made of them.
import fs from 'node:fs'
import path from 'node:path'
import { HOME, IS_WIN, asDisk } from './paths.js'

const plain = (message) => Object.assign(new Error(message), { code: 'settings' })
// (Far more than anyone writes; past them it's refused, never read in part.)
export const MAX_RULES = 2000
export const MAX_RULE = 1000

// A settings file's words, '' when there is none. Refused when there's one that can't be read: its
// limits would be left out without a word.
export function settingsText(file, whose) {
  let fd = null
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0))
    const st = fs.fstatSync(fd)
    if (!st.isFile() || st.size > 4 * 1024 * 1024) throw new Error('not a settings file')
    return fs.readFileSync(fd, 'utf8')
  } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return ''
    throw plain(`${whose} settings (${path.basename(file)}) can't be read, so Bridge AI can't keep a subagent to the limits in them.`)
  } finally {
    if (fd !== null) fs.closeSync(fd)
  }
}
export function settingsJson(file, whose) {
  const text = settingsText(file, whose)
  if (!text.trim()) return {}
  let j = null
  try { j = JSON.parse(text) } catch { /* said below */ }
  if (!j || typeof j !== 'object') throw plain(`${whose} settings (${path.basename(file)}) can't be read, so Bridge AI can't keep a subagent to the limits in them. Check that file for a typing mistake.`)
  return j
}

// ---------- A rule's path, as it's found in a copy of the folder ----------

// (A \ is a folder's on Windows alone; elsewhere it's the pattern's own.)
const CUT = IS_WIN ? /[\\/]/ : '/'
const segs = (p) => p.replace(/^([A-Za-z]):/, '/$1').split(CUT).filter(Boolean)
// One name against one part of a pattern: * any of them, ? and [...] any one (so [...] names more than
// it says, never less), \ the character after it. Each character is looked at once for each *, at most.
const MANY = 0
const ONE = 1
function parts(glob) {
  const out = []
  const g = [...asDisk(glob)]
  for (let i = 0; i < g.length; i++) {
    if (g[i] === '*') { if (out.at(-1) !== MANY) out.push(MANY) } else if (g[i] === '?') out.push(ONE)
    else if (g[i] === '[' && g.indexOf(']', i + 2) > 0) { out.push(ONE); i = g.indexOf(']', i + 2) } else out.push(g[i] === '\\' && i + 1 < g.length ? g[++i] : g[i])
  }
  return out
}
export function like(glob, name) {
  const g = parts(glob)
  const n = [...asDisk(name)]
  let [i, j, star, from] = [0, 0, -1, 0]
  while (j < n.length) {
    if (i < g.length && g[i] === MANY) { star = i++; from = j } else if (i < g.length && (g[i] === ONE || g[i] === n[j])) { i++; j++ } else if (star >= 0) { i = star + 1; j = ++from } else return false
  }
  while (g[i] === MANY) i++
  return i === g.length
}
const wild = (seg) => /[*?[\\]/.test(seg)
// One absolute path or pattern, as gitignore patterns from the folder's top: itself below it, all of
// it for one around it, none for one elsewhere.
function below(abs, folder) {
  const a = segs(folder)
  const b = segs(abs)
  let i = 0
  while (i < a.length && i < b.length && b[i] !== '**' && like(b[i], a[i])) i++
  if (i === b.length) return ['*']
  if (b[i] === '**') return [b.slice(i).join('/')]
  return i === a.length ? [`/${b.slice(i).join('/')}`] : []
}
// Where a rule's path really is: its folders up to the first * or so, followed through any link, and
// the rest as written. Null when that's where it says. (A disk that doesn't answer isn't waited on.)
const SLOW = 3000
const answered = (p) => { let timer; return Promise.race([p, new Promise((_, no) => { timer = setTimeout(() => no(plain("Bridge AI couldn't look up a folder that a rule in your agents' settings names, so it can't keep a subagent to that rule.")), SLOW) })]).finally(() => clearTimeout(timer)) }
async function reallyAt(abs) {
  if (IS_WIN && !/^[A-Za-z]:/.test(abs)) return null
  const b = abs.split(CUT).filter(Boolean)
  const top = IS_WIN ? `${b.shift()}\\` : '/'
  let n = b.findIndex(wild)
  if (n < 0) n = b.length
  for (; n > 0; n--) {
    const at = path.join(top, ...b.slice(0, n))
    const real = await answered(fs.promises.realpath(at).catch(() => null))
    if (real) return real === at ? null : [real, ...b.slice(n)].join('/')
  }
  return null
}
// A rule's path (spec: what's in its brackets, null: all) as gitignore patterns for the folder, by its
// real path. root: how it says an absolute path ('//' Claude Code's, whose /x is from the folder it
// works in, or, in your own settings, from theirs: base; '/' the others').
export async function patternsOf(spec, folder, { root = '//', base = null } = {}) {
  if (spec === null || !spec.trim() || /^(?:\.?\/?)$/.test(spec.trim())) return ['*']
  const p = spec.trim().replace(/[\r\n]/g, '?')
  const at = p === '~' || /^~[\\/]/.test(p) ? HOME + p.slice(1)
    : p.startsWith(root) || (IS_WIN && /^[A-Za-z]:[\\/]/.test(p)) ? p.replace(/^\/\//, '/')
      : p.startsWith('/') && base ? path.join(base, p)
        : /^\.\.(?:\/|$)/.test(p) ? path.join(folder, p) : null
  if (at) { const real = await reallyAt(at); return [...below(at, folder), ...(real ? below(real, folder) : [])] }
  // (From the folder: ./x and x both. At any depth where it names no folder, as gitignore has it; and
  // where it does too, since Claude Code's deny and ask rules hold for nested copies of one.)
  let own = p
  while (own.startsWith('./')) own = own.slice(2)
  if (!own) return ['*']
  const deep = !own.startsWith('/') && !own.startsWith('**/') && own.slice(0, -1).includes('/')
  const real = wild(own.split('/').find(Boolean) || '*') ? null : await reallyAt(path.join(folder, own))
  return [own.replace(/^([!#])/, '\\$1'), ...(deep ? [`**/${own}`] : []), ...(real ? below(real, folder) : [])]
}

// ---------- Whose rules ----------

const list = (x) => (Array.isArray(x) ? x.filter((r) => typeof r === 'string') : [])
const split = (r) => { const x = r.trim(); const at = x.indexOf('('); return at > 0 && x.endsWith(')') ? { tool: x.slice(0, at).trim(), spec: x.slice(at + 1, -1) } : { tool: x, spec: null } }
// (A rule's tool may have a * in it too: "*" is all of them.)
const READS = ['Read', 'Grep', 'Glob', 'LS', 'read_file']
const WRITES = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'write_file']
const isOf = (tool, names) => names.some((n) => like(tool, n))

const MANAGED_CLAUDE = () => (process.env.BRIDGE_CLAUDE_MANAGED ? process.env.BRIDGE_CLAUDE_MANAGED
  : process.platform === 'darwin' ? '/Library/Application Support/ClaudeCode/managed-settings.json'
    : IS_WIN ? 'C:\\Program Files\\ClaudeCode\\managed-settings.json' : '/etc/claude-code/managed-settings.json')
const claudeHome = (env) => env?.CLAUDE_CONFIG_DIR || path.join(HOME, '.claude')
const codexHome = (env) => env?.CODEX_HOME || path.join(HOME, '.codex')

// The settings files that hold an agent of `kind` in `folder`: [{ file, whose, base }]. main: the main
// checkout of the worktree the folder is in, if it's in one.
const upFrom = (folder) => { const out = []; for (let d = folder; ; d = path.dirname(d)) { out.push(d); if (path.dirname(d) === d) return out } }
const inRepo = (folder) => { const up = upFrom(folder); const top = up.findIndex((d) => fs.lstatSync(path.join(d, '.git'), { throwIfNoEntry: false })); return up.slice(0, top < 0 ? 1 : top + 1) }
function filesOf(kind, env, folder, main) {
  if (kind === 'agy') return [{ file: path.join(process.env.AGY_HOME || path.join(HOME, '.gemini', 'antigravity-cli'), 'settings.json'), whose: "Antigravity CLI's own", root: '/' }]
  if (kind !== 'claude') return []
  const mine = claudeHome(env)
  const org = MANAGED_CLAUDE()
  let more = []
  try { more = fs.readdirSync(org.replace(/\.json$/, '.d')).filter((f) => f.endsWith('.json')).map((f) => path.join(org.replace(/\.json$/, '.d'), f)) } catch { /* none */ }
  const out = [{ file: path.join(mine, 'settings.json'), whose: "Claude Code's own", base: mine }, ...[org, path.join(mine, 'remote-settings.json'), ...more].map((file) => ({ file, whose: "Your organization's Claude Code" }))]
  const theirs = [...upFrom(folder).flatMap((d) => ['settings.json', 'settings.local.json'].map((f) => path.join(d, '.claude', f))), ...(main ? [path.join(main, '.claude', 'settings.local.json')] : [])]
  for (const file of theirs) if (!out.some((x) => x.file === file)) out.push({ file, whose: "This folder's own Claude Code", at: path.dirname(path.dirname(file)) })
  return out
}

// The main checkout of the worktree a folder is in, or null: Claude Code keeps settings.local.json there
// for all of them. (By the .git file beside it, read as it says: it only ever adds rules. One that says
// something else than git made isn't a repository gitsafe.js reads, and nothing is copied from it.)
function mainOf(folder) {
  for (const d of upFrom(folder)) {
    const st = fs.lstatSync(path.join(d, '.git'), { throwIfNoEntry: false })
    if (!st) continue
    if (!st.isFile()) return null
    try {
      const line = settingsText(path.join(d, '.git'), "This folder's git").split('\n')[0]
      if (!line.startsWith('gitdir:')) return null
      const own = path.resolve(d, line.slice(7).trim())
      const common = path.resolve(own, settingsText(path.join(own, 'commondir'), "This folder's git").split('\n')[0].trim() || '.')
      return path.basename(common) === '.git' ? path.dirname(common) : null
    } catch { return null }
  }
  return null
}

// What holds `agents` ([{ kind, env (its account's) }]: the one that asks, the one that works) in
// `folders` (the agent's folder, as it's named and as it really is), for a subagent there:
//   unread     gitignore patterns of files they may not read: never in its copy
//   unwritten  and of files they may not change: such a change is applied by a person alone
export async function limitsOf(agents, folders) {
  const unread = new Set()
  const unwritten = new Set()
  const main = mainOf(folders.at(-1))
  let rules = 0
  for (const { kind, env } of agents) {
    if (kind === 'codex') {
      if (ownPermissions(settingsText(path.join(codexHome(env), 'config.toml'), "Codex's own"))) throw plain("Your Codex settings have permissions of your own, which a subagent can't be held to yet, so this wasn't started.")
      // (Codex reads a folder's own from the repository's top down to where it works.)
      for (const d of new Set(folders.flatMap(inRepo))) if (ownPermissions(settingsText(path.join(d, '.codex', 'config.toml'), "This folder's own Codex"))) throw plain("This folder's Codex settings have permissions of their own, which a subagent can't be held to yet, so this wasn't started.")
      continue
    }
    for (const { file, whose, base = null, at = null, root = '//' } of [...new Map(folders.flatMap((f) => filesOf(kind, env, f, main)).map((x) => [x.file, x])).values()]) {
      const j = settingsJson(file, whose)
      for (const rule of [...list(j.permissions?.deny), ...list(j.permissions?.ask)]) {
        if (++rules > MAX_RULES || rule.length > MAX_RULE) throw plain(`${whose} settings (${path.basename(file)}) have more deny and ask rules, or longer ones, than Bridge AI can keep a subagent to, so this wasn't started.`)
        const { tool, spec } = split(rule)
        const into = isOf(tool, READS) ? unread : isOf(tool, WRITES) ? unwritten : null
        if (!into) continue
        // (/x in a folder's settings is from the folder the agent works in, or the one they're in.)
        for (const f of folders) for (const from of new Set([base, at && at !== f && spec?.trim().startsWith('/') ? at : base])) for (const p of await patternsOf(spec, f, { root, base: from })) into.add(p)
      }
    }
  }
  return { unread: [...unread], unwritten: [...unwritten] }
}
// Codex's own permission profiles in a config.toml: its default one, or any named there. (A line at a
// time: a file of blank lines isn't gone over again from each of them.)
const OWN = [/^[ \t]*["']?default_permissions["']?[ \t]*=/, /^[ \t]*\[{1,2}[ \t]*["']?permissions["']?[ \t]*[.\]]/, /^[ \t]*["']?permissions["']?[ \t]*[.=]/]
export const ownPermissions = (text) => text.split(/[\r\n]/).some((l) => OWN.some((re) => re.test(l)))
