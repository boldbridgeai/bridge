// Programs called grok, laid out in a test's own folders as each one's installer leaves them
// (server/groks.js tells them apart by that, never by the name). source: the JavaScript it runs;
// name: its file's name there, which stand-ins/agent-tui.cjs goes by. POSIX.
//   xaiGrok     xAI's own installer's (x.ai/cli/install.sh): the program in ~/.grok/downloads,
//               ~/.grok/bin/grok a link to it
//   npmGrok     an npm package's: node_modules/<pkg>, and a link to its file in bin
//   ownGrok     superagent-ai/grok-cli's own installer's: a file at ~/.grok/bin/grok, with
//               ~/.grok/install.json naming where it's from
// Each gives the path it's started by.
import fs from 'node:fs'
import path from 'node:path'

const OS = { darwin: 'macos', win32: 'windows' }[process.platform] || process.platform
export const DOWNLOAD = `grok-${OS}-${process.arch === 'arm64' ? 'aarch64' : 'x86_64'}`

function program(at, home, name, source) {
  const js = path.join(home, 'stand-in-programs', `${name}.cjs`)
  for (const f of [js, at]) fs.mkdirSync(path.dirname(f), { recursive: true })
  fs.writeFileSync(js, source)
  fs.writeFileSync(at, `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`, { mode: 0o755 })
  return at
}
const link = (to, at) => { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.rmSync(at, { force: true }); fs.symlinkSync(to, at); return at }

export function xaiGrok(home, source, name = 'grok') {
  program(path.join(home, '.grok', 'downloads', DOWNLOAD), home, name, source)
  return link(path.join('..', 'downloads', DOWNLOAD), path.join(home, '.grok', 'bin', 'grok'))
}
export function npmGrok(home, bin, source, { pkg = '@vibe-kit/grok-cli', name = 'grok-cli' } = {}) {
  const at = path.join(home, 'npm-global', 'lib', 'node_modules', ...pkg.split('/'))
  const file = program(path.join(at, 'dist', 'index.js'), home, name, source)
  fs.writeFileSync(path.join(at, 'package.json'), JSON.stringify({ name: pkg, version: '0.0.34', bin: { grok: 'dist/index.js' } }))
  return link(file, path.join(bin, 'grok'))
}
export function ownGrok(home, source, name = 'grok-cli') {
  const at = program(path.join(home, '.grok', 'bin', 'grok'), home, name, source)
  fs.writeFileSync(path.join(home, '.grok', 'install.json'), JSON.stringify({ repo: 'superagent-ai/grok-cli', binaryPath: at }))
  return at
}
