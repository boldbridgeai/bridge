// What the person's own settings keep an agent from, for a subagent to be kept from too
// (multisubagent.js), so asking one never gets an agent past them: the rules of the agent that asks
// and of the one that works, whichever each is. Only ever narrows: allow rules aren't read here.
//
//   Claude Code      deny and ask rules (nobody is asked in a subagent, so an ask is a no): your
//                    settings.json, the folder's (.claude/settings.json and settings.local.json, there
//                    or in a folder around it) and your organization's file.
//                    code.claude.com/docs/en/permissions
//   Antigravity CLI  the same two lists in its settings.json. antigravity.google/docs/cli/permissions
//   Codex            permissions of your own can't be read into these, so it's refused with them.
//
// A folder's own files may be the agent's to write, so they're read as anything of its is: a plain
// file, no bigger than settings are, never waited on.
import fs from 'node:fs'
import path from 'node:path'
import { HOME, IS_WIN } from './paths.js'

const plain = (message) => Object.assign(new Error(message), { code: 'settings' })
const NAME = { claude: 'Claude Code', agy: 'Antigravity CLI', codex: 'Codex' }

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

const segs = (p) => p.replace(/^([A-Za-z]):/, '/$1').split(/[\\/]/).filter(Boolean)
const like = (glob, name) => new RegExp(`^${glob.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\[[^\]]*\]/g, '.').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i').test(name)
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
// spec: what's in a rule's brackets (null: all). root: how it says an absolute path ('//' Claude
// Code's, with one / from the settings' own folder, base; '/' the others').
export function patternsOf(spec, folder, { root = '//', base = null } = {}) {
  if (spec === null || !spec.trim() || /^(?:\.?\/?)$/.test(spec.trim())) return ['*']
  const p = spec.trim().replace(/[\r\n]/g, '?')
  const at = p === '~' || /^~[\\/]/.test(p) ? HOME + p.slice(1)
    : p.startsWith(root) || (IS_WIN && /^[A-Za-z]:[\\/]/.test(p)) ? p
      : p.startsWith('/') && base ? path.join(base, p)
        : /^\.\.(?:\/|$)/.test(p) ? path.join(folder, p) : null
  if (at) return below(at, folder)
  // (From the folder itself: ./x and x both, at any depth where it names no folder, as gitignore has it.)
  return [p.replace(/^(?:\.\/)+/, '').replace(/^([!#])/, '\\$1') || '*']
}

// ---------- Whose rules ----------

const list = (x) => (Array.isArray(x) ? x.filter((r) => typeof r === 'string') : [])
const split = (r) => { const m = /^\s*([A-Za-z_]\w*)\s*(?:\(([\s\S]*)\))?\s*$/.exec(r); return m ? { tool: m[1], spec: m[2] ?? null } : { tool: r, spec: null } }
const READS = /^(?:Read|Grep|Glob|LS|read_file)$/
const WRITES = /^(?:Edit|Write|MultiEdit|NotebookEdit|write_file)$/

const MANAGED_CLAUDE = () => (process.env.BRIDGE_CLAUDE_MANAGED ? process.env.BRIDGE_CLAUDE_MANAGED
  : process.platform === 'darwin' ? '/Library/Application Support/ClaudeCode/managed-settings.json'
    : IS_WIN ? 'C:\\Program Files\\ClaudeCode\\managed-settings.json' : '/etc/claude-code/managed-settings.json')
const claudeHome = (env) => env?.CLAUDE_CONFIG_DIR || path.join(HOME, '.claude')
const codexHome = (env) => env?.CODEX_HOME || path.join(HOME, '.codex')

// The settings files that hold an agent of `kind` in `folder`: [{ file, whose, base }].
function filesOf(kind, env, folder) {
  if (kind === 'agy') return [{ file: path.join(process.env.AGY_HOME || path.join(HOME, '.gemini', 'antigravity-cli'), 'settings.json'), whose: "Antigravity CLI's own", root: '/' }]
  if (kind !== 'claude') return []
  const mine = claudeHome(env)
  const org = MANAGED_CLAUDE()
  let more = []
  try { more = fs.readdirSync(org.replace(/\.json$/, '.d')).filter((f) => f.endsWith('.json')).map((f) => path.join(org.replace(/\.json$/, '.d'), f)) } catch { /* none */ }
  const out = [{ file: path.join(mine, 'settings.json'), whose: "Claude Code's own", base: mine }, ...[org, path.join(mine, 'remote-settings.json'), ...more].map((file) => ({ file, whose: "Your organization's Claude Code" }))]
  for (let d = folder; ; d = path.dirname(d)) {
    for (const f of ['settings.json', 'settings.local.json']) {
      const file = path.join(d, '.claude', f)
      if (!out.some((x) => x.file === file)) out.push({ file, whose: "This folder's own Claude Code" })
    }
    if (path.dirname(d) === d) return out
  }
}

// What holds `agents` ([{ kind, env (its account's) }]: the one that asks, the one that works) in
// `folders` (the agent's folder, as it's named and as it really is), for a subagent there:
//   unread     gitignore patterns of files they may not read: never in its copy
//   unwritten  and of files they may not change: such a change is applied by a person alone
//   careful    whether anything of theirs limits what they do at all (a rule, a hook that may say no):
//              then a check is never run without a person's OK
export function limitsOf(agents, folders) {
  const unread = new Set()
  const unwritten = new Set()
  let careful = false
  for (const { kind, env } of agents) {
    if (kind === 'codex') {
      const home = codexHome(env)
      const text = settingsText(path.join(home, 'config.toml'), "Codex's own")
      if (ownPermissions(text)) throw plain('Your Codex settings have permissions of your own, which a subagent can\'t be held to yet, so this wasn\'t started.')
      if (/^\s*(?:\[+\s*)?"?(?:hooks|features\.hooks)\b/m.test(text) || fs.existsSync(path.join(home, 'hooks.json'))) careful = true
      try { for (const f of fs.readdirSync(path.join(home, 'rules'))) if (/forbidden|prompt/.test(settingsText(path.join(home, 'rules', f), "Codex's own"))) careful = true } catch (e) { if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') careful = true }
      continue
    }
    for (const { file, whose, base = null, root = '//' } of [...new Map(folders.flatMap((f) => filesOf(kind, env, f)).map((x) => [x.file, x])).values()]) {
      const j = settingsJson(file, whose)
      if (j.hooks?.PreToolUse?.length || j.hooks?.PermissionRequest?.length) careful = true
      for (const { tool, spec } of [...list(j.permissions?.deny), ...list(j.permissions?.ask)].map(split)) {
        careful = true
        const into = READS.test(tool) ? unread : WRITES.test(tool) ? unwritten : null
        if (into) for (const f of folders) for (const p of patternsOf(spec, f, { root, base })) into.add(p)
      }
    }
  }
  return { unread: [...unread], unwritten: [...unwritten], careful }
}
// Codex's own permission profiles in a config.toml: its default one, or any named there.
export const ownPermissions = (text) => /^\s*"?default_permissions"?\s*=/m.test(text) || /^\s*\[+\s*"?permissions"?\s*[.\]]/m.test(text) || /^\s*"?permissions"?\s*[.=]/m.test(text)
export const limitName = (kind) => NAME[kind] || 'your agent'
