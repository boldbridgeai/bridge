// Whose `grok` is whose. xAI's own agent, Grok Build, is started with `grok`, and so are agents other
// people make, one of which Bridge AI set up until now (@vibe-kit/grok-cli, which says itself that it
// isn't xAI's). So the name says nothing: each `grok` here is told by what it belongs to, and nothing
// is run to find out.
//   xAI's    its npm package (@xai-official/grok, or the one for this system it brings:
//            registry.npmjs.org/@xai-official/grok), winget's (xAI.GrokBuild), or its own installer's
//            (x.ai/cli/install.sh and install.ps1): kept in ~/.grok/downloads, with ~/.grok/bin/grok a
//            link to it, or a copy of it on Windows
//   another  any other npm package's, or the one superagent-ai/grok-cli's own installer puts at
//            ~/.grok/bin/grok, with ~/.grok/install.json beside it naming where it's from
//   unknown  none of those (a script of yours, a version manager's shim): never said to be xAI's
// The one from others is the agent 'grok-cli', found and started as before, never installed; xAI's is
// 'grok' (agents.js). Both can be here at once, each started by its own full path.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { IS_WIN } from './paths.js'

// Who makes the ones Bridge AI knows, by npm package.
const MAKERS = { '@vibe-kit/grok-cli': 'Vibe Kit', 'grok-dev': 'Superagent' }
const XAI = /^@xai-official\/grok(?:-|$)/
const WINGET = /[\\/]WinGet[\\/]Packages[\\/]xAI\.GrokBuild/i
const EXTS = IS_WIN ? (process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean) : ['']
const root = () => process.env.GROK_HOME || path.join(os.homedir(), '.grok')
const real = (p) => fs.promises.realpath(p).catch(() => p)
const names = (dir) => fs.promises.readdir(dir).catch(() => [])

// A program this computer can run, by its folder and name, or null.
async function at(dir, name) {
  for (const ext of EXTS) {
    const p = path.join(dir, name + ext)
    try {
      if (!(await fs.promises.stat(p)).isFile()) continue
      if (!IS_WIN) await fs.promises.access(p, fs.constants.X_OK)
      return p
    } catch { /* not here */ }
  }
  return null
}

// The npm package a file is in, by the last node_modules folder on its way: the name its package.json
// says, else its folder's. A small script (npm's .cmd on Windows, pnpm's on any system) names the
// file it starts instead.
const IN_PACKAGE = /^(.*[\\/]node_modules[\\/]((?:@[^\\/"'\s]+[\\/])?[^\\/"'\s@.][^\\/"'\s]*))[\\/]/s
async function packageOf(file) {
  const m = IN_PACKAGE.exec(file)
  if (m) {
    const said = await fs.promises.readFile(path.join(m[1], 'package.json'), 'utf8').then((s) => JSON.parse(s).name, () => null)
    return typeof said === 'string' && said ? said : m[2].replace(/\\/g, '/')
  }
  const st = await fs.promises.stat(file).catch(() => null)
  if (!st || st.size > 16 * 1024) return null
  const text = await fs.promises.readFile(file, 'utf8').catch(() => '')
  if (!/^#!|^@|%~?dp0/.test(text)) return null
  const named = [...text.matchAll(/node_modules[\\/]((?:@[^\\/"'\s]+[\\/])?[^\\/"'\s@.][^\\/"'\s]*)[\\/]/g)].at(-1)
  return named ? named[1].replace(/\\/g, '/') : null
}

// What one of them is: { xai: true }, { maker, pkg } (someone else's), or { unknown: true }.
async function whose(p) {
  const [file, home] = await Promise.all([real(p), real(root())])
  const other = (pkg) => (XAI.test(pkg) ? { xai: true } : { maker: MAKERS[pkg] || null, pkg })
  const dir = path.dirname(file)
  if (dir === path.join(home, 'downloads') && /^(?:grok|agent-host)-/.test(path.basename(file))) return { xai: true }
  if (WINGET.test(file)) return { xai: true }
  if (dir === path.join(home, 'bin')) {
    // (npm's xAI package puts its versions here too: grok-<version>, with grok a link to it.)
    if (/^grok-\d/.test(path.basename(file))) return { xai: true }
    // A file of its own there: xAI's own copy (Windows) is one of its downloads, to the byte's count.
    const { size } = await fs.promises.stat(file).catch(() => ({ size: -1 }))
    for (const d of ['downloads', 'bin']) {
      for (const n of await names(path.join(home, d))) {
        if (/^grok-(?:\d|windows)/.test(n) && (await fs.promises.stat(path.join(home, d, n)).catch(() => null))?.size === size) return { xai: true }
      }
    }
    const from = await fs.promises.readFile(path.join(home, 'install.json'), 'utf8').then((s) => JSON.parse(s)?.repo, () => null)
    if (from === 'superagent-ai/grok-cli') return other('grok-dev')
  }
  const pkg = await packageOf(file)
  return pkg ? other(pkg) : { unknown: true }
}

// xAI's download for this computer, as its installer names it (grok-macos-aarch64, …).
const DOWNLOAD = `grok-${{ darwin: 'macos', win32: 'windows' }[process.platform] || process.platform}-${process.arch === 'arm64' ? 'aarch64' : 'x86_64'}`

// Every `grok` here, on this PATH and in xAI's own folder, which its installer doesn't always put on it:
//   xai      { path }, or null
//   other    { path, maker, pkg, unknown }, the first that isn't xAI's, or null
//   first    what `grok` starts in a terminal: 'xai', 'other' or null
//   beside   something of yours answers to grok, or to agent (Cursor's: xAI's installer puts that name in
//            your folders too), so xAI's goes in its own folder only (agents.js installCommand)
//   inTheWay the path of a `grok` that isn't xAI's, where xAI's installer would put its own over it
export async function find(PATH) {
  const own = path.join(root(), 'bin')
  const dirs = [...new Set(String(PATH || '').split(path.delimiter).filter(Boolean))]
  const out = { xai: null, other: null, first: null, beside: false, inTheWay: null }
  for (const dir of dirs.includes(own) ? dirs : [...dirs, own]) {
    const p = await at(dir, 'grok')
    if (!p) continue
    const w = await whose(p)
    if (dirs.includes(dir)) out.first ||= w.xai ? 'xai' : 'other'
    if (w.xai) out.xai ||= { path: p }
    else {
      out.other ||= { path: p, ...w }
      if (dir === own) out.inTheWay = p
    }
  }
  // (Its own name there taken by another since: xAI's is still where its installer keeps it.)
  if (!out.xai && out.inTheWay) { const p = await at(path.join(root(), 'downloads'), DOWNLOAD); if (p) out.xai = { path: p } }
  out.beside = !!out.other
  for (const dir of dirs) {
    if (out.beside) break
    const p = await at(dir, 'agent')
    if (p) { out.beside = !(await whose(p)).xai; break }
  }
  return out
}

// Who makes one of them, as its row says it (AgentSetup.jsx).
export const madeBy = (o) => (o.maker ? { name: o.maker, not: 'xAI' } : o.pkg ? { pkg: o.pkg, not: 'xAI' } : { unknown: true, not: 'xAI' })
