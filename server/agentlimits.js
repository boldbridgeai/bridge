// What the person's own settings keep an agent from, for a subagent to be kept from too
// (multisubagent.js), so asking one never gets an agent past them: the rules of the agent that asks
// and of the one that works, whichever each is. Only ever narrows: allow rules aren't read here, nor
// what carves something out of a rule (!path), and where two readings of a rule differ, both hold.
//
//   Claude Code      deny and ask rules (nobody is asked in a subagent, so an ask is a no) and what its
//                    sandbox may not read or write: your settings.json, the folder's
//                    (.claude/settings.json and settings.local.json, there or in a folder around it; in
//                    a worktree, the main checkout's settings.local.json too, where Claude Code keeps
//                    it) and your organization's.
//                    code.claude.com/docs/en/permissions, /sandboxing
//   Antigravity CLI  the same two lists in its settings.json. antigravity.google/docs/cli/permissions
//   Codex            permissions of your own can't be read into these, so it's refused with them,
//                    yours or the folder's (.codex/config.toml).
//   Your organization's  Claude Code's managed settings, wherever they come from: its file and the folder
//                    beside it, a Mac's management profile, Windows' registry, and what its server sent
//                    (code.claude.com/docs/en/managed-settings). Codex's requirements and managed
//                    settings: its files, a Mac's management profile, and what its cloud sent
//                    (learn.chatgpt.com/docs/enterprise/managed-configuration). They hold whichever of
//                    the two agents they're for. Any that can't be read in full, or that hold it in a
//                    way a subagent can't be held to: none is started, saying so.
//
// A folder's own files may be the agent's to write, so they're read as anything of its is: a plain
// file, no bigger than settings are, never waited on; so many rules, each so long; compared by steps
// that take no longer than what's compared is long, never by a regular expression made of them; and one
// limit on what all of a folder's rules may take, in time and in size (spending), with everything else
// Bridge AI does let in between.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { parse as parseToml } from 'smol-toml'
import { HOME, IS_MAC, IS_WIN, asDisk } from './paths.js'

const plain = (message) => Object.assign(new Error(message), { code: 'settings' })
// (Far more than anyone writes; past them it's refused, never read in part.)
export const MAX_RULES = 2000
export const MAX_RULE = 1000
// ...and all of them together: how long going over them may take, the settings files' sizes, the rules'.
export const MAX_ALL = { ms: 3000, bytes: 8 * 1024 * 1024, rules: 256 * 1024 }

// A settings file's words, '' when there is none. Refused when there's one that can't be read: its
// limits would be left out without a word.
export function settingsText(file, whose, spend = null) {
  let fd = null
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0))
    const st = fs.fstatSync(fd)
    if (!st.isFile() || st.size > 4 * 1024 * 1024) throw new Error('not a settings file')
    spend?.read(st.size)
    return fs.readFileSync(fd, 'utf8')
  } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return ''
    if (e.code === 'settings') throw e
    throw plain(`${whose} settings (${path.basename(file)}) can't be read, so Bridge AI can't keep a subagent to the limits in them.`)
  } finally {
    if (fd !== null) fs.closeSync(fd)
  }
}
export function settingsJson(file, whose, spend = null) {
  const text = settingsText(file, whose, spend)
  return text.trim() ? asJson(text, whose, path.basename(file)) : {}
}
function asJson(text, whose, name) {
  let j = null
  try { j = JSON.parse(text.replace(/^\ufeff/, '')) } catch { /* said below */ }
  if (!j || typeof j !== 'object' || Array.isArray(j)) throw plain(`${whose} settings (${name}) can't be read, so Bridge AI can't keep a subagent to the limits in them. Check that file for a typing mistake.`)
  return j
}
// A Codex config.toml, as Codex reads it: its keys however they're written there.
export function settingsToml(text, whose, name = 'config.toml') {
  try { return parseToml(text.replace(/^\ufeff/, '')) } catch { throw plain(`${whose} settings (${name}) can't be read, so Bridge AI can't keep a subagent to the limits in them. Check that file for a typing mistake.`) }
}

// What going over one folder's rules may take, all of them together (MAX_ALL): past it, refused, never
// gone over in part. turn(): called between steps, which lets everything else have a turn too. What was
// looked up on the disk is kept meanwhile, so rules below one folder look it up once.
const SLOW = "Bridge AI couldn't look up a folder that a rule in your agents' settings names, so it can't keep a subagent to that rule."
const tooMuch = () => plain("The rules in your agents' settings here take too long to go over, or are too large, for Bridge AI to keep a subagent to them, so this wasn't started. Look at this folder's own .claude/settings.json first.")
function spending({ ms, bytes, rules } = MAX_ALL) {
  const until = performance.now() + ms
  let last = performance.now()
  const real = new Map()
  const links = new Map()
  // (A disk that doesn't answer isn't waited on.)
  const answered = (p) => { let timer; return Promise.race([p, new Promise((_, no) => { timer = setTimeout(() => no(plain(SLOW)), Math.max(0, until - performance.now())) })]).finally(() => clearTimeout(timer)) }
  const once = (kept, key, look) => { if (!kept.has(key)) kept.set(key, look()); return answered(kept.get(key)) }
  return {
    read: (n) => { if ((bytes -= n) < 0) throw tooMuch() },
    rule: (n) => { if ((rules -= n) < 0) throw tooMuch() },
    async turn() {
      if (performance.now() > until) throw tooMuch()
      if (performance.now() - last > 10) { await new Promise((r) => setImmediate(r)); last = performance.now() }
    },
    real: (p) => once(real, p, () => fs.promises.realpath(p).catch(() => null)),
    // (The names in a folder that a * could mean: its links, and those of its own folders.)
    names: (dir) => once(links, dir, () => fs.promises.readdir(dir, { withFileTypes: true }).then((l) => l.filter((e) => e.isSymbolicLink() || e.isDirectory()), () => [])),
  }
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
  let shut = 0 // (where the next ] after a [ is: looked for once, from there on)
  for (let i = 0; i < g.length; i++) {
    if (g[i] === '*') { if (out.at(-1) !== MANY) out.push(MANY); continue }
    if (g[i] === '?') { out.push(ONE); continue }
    if (g[i] === '[') {
      if (shut >= 0 && shut < i + 2) shut = g.indexOf(']', i + 2)
      if (shut > 0) { out.push(ONE); i = shut; continue }
    }
    out.push(g[i] === '\\' && i + 1 < g.length ? g[++i] : g[i])
  }
  return out
}
export const like = (glob, name) => likeParts(parts(glob), name)
function likeParts(g, name) {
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
// Where a rule's path really is: its folders followed one at a time, through any link and up at a "..",
// as the disk would; at a * through each link it could mean; and the rest as written, from the first
// that isn't there or that's any number of folders (**). As patterns from the folder's top (below).
const below1 = (p, dir) => p === dir || p.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep)
// (A Mac asks the person before a program lists these: not for a rule, unless the agent works in there.)
const ASKED = IS_MAC ? ['Desktop', 'Documents', 'Downloads', 'Library', 'Movies', 'Music', 'Pictures'].map((d) => path.join(HOME, d)).concat('/Volumes') : []
const mayList = (dir, folder) => !ASKED.some((d) => below1(dir, d) && !below1(folder, d))
async function reallyAt(abs, folder, spend) {
  if (IS_WIN && !/^[A-Za-z]:/.test(abs)) return []
  const b = abs.split(CUT).filter((x) => x && x !== '.')
  const out = new Set()
  const follow = async (start, from) => {
    let at = start
    let i = from
    for (; i < b.length && b[i] !== '**'; i++) {
      await spend.turn()
      if (b[i] === '..') { at = path.dirname(at); continue }
      if (wild(b[i])) {
        const means = parts(b[i])
        for (const e of mayList(at, folder) ? await spend.names(at) : []) {
          const p = path.join(at, e.name)
          if (!(e.isSymbolicLink() || below1(folder, p)) || !likeParts(means, e.name)) continue
          await spend.turn()
          const real = await spend.real(p)
          if (real) await follow(real, i + 1)
        }
        break
      }
      const real = await spend.real(path.join(at, b[i]))
      if (!real) break
      at = real
    }
    const rest = b.slice(i)
    if (!rest.includes('..')) for (const x of below([at === '/' ? '' : at, ...rest].join('/') || '/', folder)) out.add(x)
    if (out.size > MAX_RULES) throw tooMuch()
  }
  await follow(IS_WIN ? `${b.shift()}\\` : '/', 0)
  return [...out]
}
// A rule's path (spec: what's in its brackets, null: all) as gitignore patterns for the folder, by its
// real path. root: how it says an absolute path ('//' Claude Code's, whose /x is from the folder it
// works in, or, in your own settings, from theirs: base; '/' the others').
export async function patternsOf(spec, folder, { root = '//', base = null, spend = spending() } = {}) {
  if (spec === null || !spec.trim() || /^(?:\.?\/?)$/.test(spec.trim())) return ['*']
  const p = spec.trim().replace(/[\r\n]/g, '?')
  // (Its ".." taken as written, and, in reallyAt, as the disk would.)
  const flat = (x) => (x.split(CUT).includes('..') ? path.normalize(x) : x)
  const at = p === '~' || /^~[\\/]/.test(p) ? HOME + p.slice(1)
    : p.startsWith(root) || (IS_WIN && /^[A-Za-z]:[\\/]/.test(p)) ? p.replace(/^\/\//, '/')
      : p.startsWith('/') && base ? base + p
        : flat(p).split(CUT)[0] === '..' ? `${folder}/${p}` : null
  if (at) return [...new Set([...below(flat(at), folder), ...await reallyAt(at, folder, spend)])]
  // (From the folder: ./x and x both. At any depth where it names no folder, as gitignore has it; and
  // where it does too, since Claude Code's deny and ask rules hold for nested copies of one.)
  let own = flat(p)
  while (own.startsWith('./')) own = own.slice(2)
  if (!own || own === '.') return ['*']
  const deep = !own.startsWith('/') && !own.startsWith('**/') && own.slice(0, -1).includes('/')
  const bare = (x) => x.replace(/^\/+|\/+$/g, '')
  const really = own.startsWith('**') ? [] : (await reallyAt(`${folder}/${p}`, folder, spend)).filter((x) => bare(x) !== bare(own))
  return [own.replace(/^([!#])/, '\\$1'), ...(deep ? [`**/${own}`] : []), ...really]
}

// ---------- Whose rules ----------

const list = (x) => (Array.isArray(x) ? x.filter((r) => typeof r === 'string') : [])
const split = (r) => { const x = r.trim(); const at = x.indexOf('('); return at > 0 && x.endsWith(')') ? { tool: x.slice(0, at).trim(), spec: x.slice(at + 1, -1) } : { tool: x, spec: null } }
// (A rule's tool may have a * in it too: "*" is all of them.)
const READS = ['Read', 'Grep', 'Glob', 'LS', 'read_file']
const WRITES = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'write_file']
const isOf = (tool, names) => { const g = parts(tool); return names.some((n) => likeParts(g, n)) }

// Where your organization's settings are, on this computer. BRIDGE_ORG_ROOT: a folder to look in for all
// of them instead, as if it were the disk's top, and no registry (the tests' own, so they never read a
// real one). BRIDGE_CLAUDE_MANAGED: another file to read as Claude Code's (tests).
function orgPlaces() {
  const root = process.env.BRIDGE_ORG_ROOT || null
  const at = (...p) => (root ? path.join(root, ...p) : IS_WIN ? path.join(`${process.env.SystemDrive || 'C:'}\\`, ...p) : path.join('/', ...p))
  return {
    claude: process.env.BRIDGE_CLAUDE_MANAGED || path.join(IS_MAC ? at('Library', 'Application Support', 'ClaudeCode') : IS_WIN ? at('Program Files', 'ClaudeCode') : at('etc', 'claude-code'), 'managed-settings.json'),
    codex: IS_WIN ? at('ProgramData', 'OpenAI', 'Codex') : at('etc', 'codex'),
    profiles: IS_MAC ? [at('Library', 'Managed Preferences'), at('Library', 'Managed Preferences', os.userInfo().username)] : [],
    registry: IS_WIN && !root,
  }
}
const isAbsent = (e) => e.code === 'ENOENT' || e.code === 'ENOTDIR'
const run = (file, args) => new Promise((resolve) => execFile(file, args, { timeout: 5000, maxBuffer: 8 * 1024 * 1024, windowsHide: true }, (err, stdout) => resolve({ err, out: String(stdout || '') })))
const cantRead = (whose, name) => plain(`${whose} settings (${name}) can't be read in full, so Bridge AI can't keep a subagent to them and this wasn't started.`)
// What a Mac's management profile sets for `domain`: [{ j, name }], its keys and values.
async function profiles(domain, whose, places) {
  const out = []
  for (const dir of places.profiles) {
    const name = `${domain}.plist`
    const file = path.join(dir, name)
    try { fs.statSync(file) } catch (e) { if (isAbsent(e)) continue; throw cantRead(whose, name) }
    // (As JSON, which has no word for some of what one can hold: then it isn't read in part.)
    const r = await run('/usr/bin/plutil', ['-convert', 'json', '-o', '-', '--', file])
    if (r.err) throw cantRead(whose, name)
    out.push({ j: asJson(r.out, whose, name), name })
  }
  return out
}
// What Windows' reg.exe says of Claude Code's own value: its JSON, or null (nothing it can be read from).
export const regValue = (out) => /^[ \t]+Settings[ \t]+REG_(?:EXPAND_)?SZ[ \t]+(\S[\s\S]*?)\s*$/m.exec(out)?.[1] ?? null
async function registry(whose) {
  const out = []
  for (const hive of ['HKLM', 'HKCU']) {
    const r = await run(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe'), ['query', `${hive}\\SOFTWARE\\Policies\\ClaudeCode`, '/v', 'Settings'])
    if (r.err?.code === 1) continue // (none there)
    const text = r.err ? null : regValue(r.out)
    if (text === null) throw cantRead(whose, 'the registry')
    out.push({ j: asJson(text, whose, 'the registry'), name: 'the registry' })
  }
  return out
}
// Your organization's Claude Code settings, all there are: [{ j, name }]. Refused where some of what
// they hold it to is a program's to say (a policy helper, a hook that allows or refuses a tool).
const DECIDES = ['PreToolUse', 'PermissionRequest']
async function claudeOrg(home, places, spend) {
  const whose = "Your organization's Claude Code"
  const beside = places.claude.replace(/\.json$/, '.d')
  let more = []
  try { more = fs.readdirSync(beside).filter((f) => f.endsWith('.json') && !f.startsWith('.')).map((f) => path.join(beside, f)) } catch (e) { if (!isAbsent(e)) throw cantRead(whose, path.basename(beside)) }
  const out = [places.claude, ...more, path.join(home, 'remote-settings.json')].map((file) => ({ j: settingsJson(file, whose, spend), name: path.basename(file) }))
  out.push(...await profiles('com.anthropic.claudecode', whose, places), ...(places.registry ? await registry(whose) : []))
  for (const { j } of out) {
    if (j.policyHelper || DECIDES.some((k) => (Array.isArray(j.hooks?.[k]) ? j.hooks[k].length : j.hooks?.[k]))) throw plain("Your organization's Claude Code settings leave what it may do to a program of theirs, which Bridge AI can't hold a subagent to, so this wasn't started.")
  }
  return out
}
// Your organization's Codex settings: refused where there's any requirement (each is a limit, and there
// is no way yet to hold a subagent to one), or a setting that chooses how it's held or when it asks.
const named = (j, re) => !!j && typeof j === 'object' && Object.entries(j).some(([k, v]) => re.test(k) || named(v, re))
async function codexOrg(home, places, spend) {
  const whose = "Your organization's Codex"
  const found = [] // { text, name, what: 'default' | 'managed' | 'required' }
  const file = (f, what) => found.push({ text: settingsText(f, whose, spend), name: path.basename(f), what })
  file(path.join(places.codex, 'config.toml'), 'default')
  for (const dir of [places.codex, home]) file(path.join(dir, 'managed_config.toml'), 'managed')
  file(path.join(places.codex, 'requirements.toml'), 'required')
  for (const { j, name } of await profiles('com.openai.codex', whose, places)) {
    for (const [key, what] of [['config_toml_base64', 'managed'], ['requirements_toml_base64', 'required']]) {
      if (j[key] === undefined) continue
      if (typeof j[key] !== 'string') throw cantRead(whose, name)
      found.push({ text: Buffer.from(j[key], 'base64').toString('utf8'), name, what })
    }
  }
  // (What its cloud sent, kept beside your own settings: codex-rs/cloud-config/src/cache.rs.)
  let kept = []
  try { kept = fs.readdirSync(home).filter((f) => /^(?:cloud-(?:config-bundle|requirements)-cache|managed-config-.+)\.json$/.test(f)) } catch (e) { if (!isAbsent(e)) throw cantRead(whose, path.basename(home)) }
  for (const name of kept) {
    const got = settingsJson(path.join(home, name), whose, spend).signed_payload
    const s = got && typeof got === 'object' ? got : null
    const own = [s?.bundle?.config_toml?.enterprise_managed, s?.bundle?.requirements_toml?.enterprise_managed]
    if (own.every(Array.isArray)) own.forEach((l, i) => l.forEach((x) => found.push({ text: x?.contents, name, what: i ? 'required' : 'managed' })))
    else if (s && 'contents' in s) found.push({ text: s.contents ?? '', name, what: 'required' })
    else throw cantRead(whose, name)
  }
  for (const { text, name, what } of found) {
    if (typeof text !== 'string') throw cantRead(whose, name)
    const j = settingsToml(text, whose, name)
    if (what === 'required' ? Object.keys(j).length : named(j, what === 'managed' ? /sandbox|permission|approv/i : /sandbox|permission/i)) throw plain("Your organization's settings limit what Codex may do here, in a way Bridge AI can't hold a subagent to yet, so this wasn't started.")
  }
}
const claudeHome = (env) => env?.CLAUDE_CONFIG_DIR || path.join(HOME, '.claude')
const codexHome = (env) => env?.CODEX_HOME || path.join(HOME, '.codex')

// The settings files of yours that hold an agent of `kind` in `folder`: [{ file, whose, base }]. main: the main
// checkout of the worktree the folder is in, if it's in one.
const upFrom = (folder) => { const out = []; for (let d = folder; ; d = path.dirname(d)) { out.push(d); if (path.dirname(d) === d) return out } }
const inRepo = (folder) => { const up = upFrom(folder); const top = up.findIndex((d) => fs.lstatSync(path.join(d, '.git'), { throwIfNoEntry: false })); return up.slice(0, top < 0 ? 1 : top + 1) }
function filesOf(kind, env, folder, main) {
  if (kind === 'agy') return [{ file: path.join(process.env.AGY_HOME || path.join(HOME, '.gemini', 'antigravity-cli'), 'settings.json'), whose: "Antigravity CLI's own", root: '/' }]
  if (kind !== 'claude') return []
  const mine = claudeHome(env)
  const out = [{ file: path.join(mine, 'settings.json'), whose: "Claude Code's own", base: mine }]
  const theirs = [...upFrom(folder).flatMap((d) => ['settings.json', 'settings.local.json'].map((f) => path.join(d, '.claude', f))), ...(main ? [path.join(main, '.claude', 'settings.local.json')] : [])]
  for (const file of theirs) if (!out.some((x) => x.file === file)) out.push({ file, whose: "This folder's own Claude Code", at: path.dirname(path.dirname(file)) })
  return out
}

// The main checkout of the worktree a folder is in, or null: Claude Code keeps settings.local.json there
// for all of them. (By the .git file beside it, read as it says: it only ever adds rules. One that says
// something else than git made isn't a repository gitsafe.js reads, and nothing is copied from it. Nor is
// one on another computer looked at: Windows would sign in to it with your name, for a line an agent wrote.)
export const overNetwork = (p, win = IS_WIN) => win && /^[\\/]{2}/.test(p)
function mainOf(folder) {
  for (const d of upFrom(folder)) {
    const st = fs.lstatSync(path.join(d, '.git'), { throwIfNoEntry: false })
    if (!st) continue
    if (!st.isFile()) return null
    try {
      const line = settingsText(path.join(d, '.git'), "This folder's git").split('\n')[0]
      if (!line.startsWith('gitdir:')) return null
      const own = path.resolve(d, line.slice(7).trim())
      if (overNetwork(own) && !overNetwork(d)) return null
      const common = path.resolve(own, settingsText(path.join(own, 'commondir'), "This folder's git").split('\n')[0].trim() || '.')
      if (overNetwork(common) && !overNetwork(d)) return null
      return path.basename(common) === '.git' ? path.dirname(common) : null
    } catch { return null }
  }
  return null
}

// What holds `agents` ([{ kind, env (its account's) }]: the one that asks, the one that works) in
// `folders` (the agent's folder, as it's named and as it really is), for a subagent there:
//   unread     gitignore patterns of files they may not read: never in its copy
//   unwritten  and of files they may not change: such a change is applied by a person alone
export async function limitsOf(agents, folders, { most = MAX_ALL } = {}) {
  const unread = new Set()
  const unwritten = new Set()
  const spend = spending(most)
  const main = mainOf(folders.at(-1))
  const places = orgPlaces()
  const done = new Set() // (what's been taken: two agents of a kind share most of it)
  const first = (key) => !done.has(key) && !!done.add(key)
  let rules = 0
  // (Both lists of one settings file, and what its sandbox may not touch.)
  const take = async (j, whose, name, { base = null, at = null, root = '//' } = {}) => {
    const box = j.sandbox?.filesystem
    const secret = Array.isArray(j.sandbox?.credentials?.files) ? j.sandbox.credentials.files.map((x) => x?.path) : []
    const all = [...list(j.permissions?.deny), ...list(j.permissions?.ask)].map((rule) => ({ rule, ...split(rule) }))
    // (Its sandbox's paths: /x is the disk's, not the folder's.)
    all.push(...[...list(box?.denyRead), ...list(secret)].map((p) => ({ rule: p, tool: 'Read', spec: p, root: '/' })), ...list(box?.denyWrite).map((p) => ({ rule: p, tool: 'Edit', spec: p, root: '/' })))
    for (const x of all) {
      await spend.turn()
      if (++rules > MAX_RULES || x.rule.length > MAX_RULE) throw plain(`${whose} settings (${name}) have more deny and ask rules, or longer ones, than Bridge AI can keep a subagent to, so this wasn't started.`)
      spend.rule(x.rule.length)
      const into = isOf(x.tool, READS) ? unread : isOf(x.tool, WRITES) ? unwritten : null
      if (!into) continue
      // (/x in a folder's settings is from the folder the agent works in, or the one they're in.)
      for (const f of folders) for (const from of new Set([base, at && at !== f && x.spec?.trim().startsWith('/') ? at : base])) for (const p of await patternsOf(x.spec, f, { root: x.root || root, base: from, spend })) into.add(p)
    }
  }
  for (const { kind, env } of agents) {
    if (kind === 'codex') {
      const home = codexHome(env)
      if (!first(`codex ${home}`)) continue
      await codexOrg(home, places, spend)
      if (ownPermissions(settingsToml(settingsText(path.join(home, 'config.toml'), "Codex's own", spend), "Codex's own"))) throw plain("Your Codex settings have permissions of your own, which a subagent can't be held to yet, so this wasn't started.")
      // (Codex reads a folder's own from the repository's top down to where it works.)
      for (const d of new Set(folders.flatMap(inRepo))) { await spend.turn(); if (ownPermissions(settingsToml(settingsText(path.join(d, '.codex', 'config.toml'), "This folder's own Codex", spend), "This folder's own Codex"))) throw plain("This folder's Codex settings have permissions of their own, which a subagent can't be held to yet, so this wasn't started.") }
      continue
    }
    if (kind === 'claude' && first(`claude ${claudeHome(env)}`)) for (const { j, name } of await claudeOrg(claudeHome(env), places, spend)) await take(j, "Your organization's Claude Code", name)
    for (const { file, whose, ...o } of [...new Map(folders.flatMap((f) => filesOf(kind, env, f, main)).map((x) => [x.file, x])).values()]) {
      if (!first(file)) continue
      await spend.turn()
      await take(settingsJson(file, whose, spend), whose, path.basename(file), o)
    }
  }
  return { unread: [...unread], unwritten: [...unwritten] }
}
// Whether a Codex config.toml (settingsToml) has permission profiles of its own: its default one, or any
// named there, in a profile of it too.
export const ownPermissions = (j) => [j, ...Object.values(j.profiles && typeof j.profiles === 'object' ? j.profiles : {})].some((x) => x?.default_permissions !== undefined || x?.permissions !== undefined)
