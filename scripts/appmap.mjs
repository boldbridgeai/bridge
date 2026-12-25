#!/usr/bin/env node
// What Report this may name of the app itself (shared/appmap.json), so the crash server keeps only
// that (shared/problemreport.js checkDetails): the routes the server answers (their templates, as
// the code registers them), the app's own source files (a place in the code is one of them), and
// the ERR_ codes Node defines plus the app's own. Anything else a report says in their place is left
// out: a route, a file or a code is never someone's words.
//   node scripts/appmap.mjs           write it from this checkout (and the Node running this)
//   node scripts/appmap.mjs --check   say whether it lists all of this checkout's routes and files
//                                     (npm run release checks it, as it does the manual)
// Node's codes are read from the Node running this (its own errors, as its binary has them) and
// added to those already listed, so a release made on another Node never takes one away.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = path.join(ROOT, 'shared', 'appmap.json')
// Where the server's code is: what a place in a stack can be.
const DIRS = ['server', 'shared', 'desktop', 'bin', 'src']
const CODE = /\.(?:m?js|cjs|jsx)$/

function walk(dir, out = []) {
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.') || (dir === 'desktop' && e.name === 'build')) continue // (desktop/build: what a build of the app leaves, not its source)
    const rel = `${dir}/${e.name}`
    if (e.isDirectory()) walk(rel, out)
    else if (CODE.test(e.name)) out.push(rel)
  }
  return out
}
// The routes: every app.get('/…'), app.post([…]) and so on in server/, as their templates.
const ROUTE = /\bapp\.(?:get|post|put|patch|delete|all)\(\s*(\[[^\]]*\]|'[^']*')/g
function routesOf(files) {
  const out = new Set()
  for (const f of files.filter((x) => x.startsWith('server/'))) {
    for (const m of fs.readFileSync(path.join(ROOT, f), 'utf8').matchAll(ROUTE)) {
      for (const r of m[1].matchAll(/'(\/[^']*)'/g)) out.add(r[1])
    }
  }
  return [...out].sort()
}
// Node's own ERR_ codes, as the Node running this has them, and the app's own (code: 'ERR_…').
function codesOf(files) {
  const out = new Set()
  const bin = fs.readFileSync(process.execPath).toString('latin1')
  for (const m of bin.matchAll(/(?<![A-Za-z0-9_])ERR_[A-Z][A-Z0-9_]{1,60}[A-Z0-9](?![A-Za-z0-9_])/g)) out.add(m[0])
  for (const f of files) for (const m of fs.readFileSync(path.join(ROOT, f), 'utf8').matchAll(/code: '(ERR_[A-Z][A-Z0-9_]{2,60})'/g)) out.add(m[1])
  return out
}

const files = DIRS.flatMap((d) => (fs.existsSync(path.join(ROOT, d)) ? walk(d) : [])).sort()
const routes = routesOf(files)
let was = null
try { was = JSON.parse(fs.readFileSync(OUT, 'utf8')) } catch { /* none yet */ }
if (process.argv.includes('--check')) {
  // (Every route and file this checkout has is listed; one listed that's gone since does no harm.)
  const missing = (have, listed) => have.filter((x) => !new Set(listed || []).has(x))
  const routesOff = missing(routes, was?.routes)
  const filesOff = missing(files, was?.files)
  if (was && !routesOff.length && !filesOff.length) process.exit(0)
  console.error(`shared/appmap.json doesn't list all of this checkout's routes and files: ${[...routesOff, ...filesOff].slice(0, 8).join(', ')}${routesOff.length + filesOff.length > 8 ? '…' : ''}`)
  process.exit(1)
}
const errCodes = [...new Set([...(was?.errCodes || []), ...codesOf(files)])].sort()
fs.writeFileSync(OUT, `${JSON.stringify({ about: 'What Report this may name of the app itself; built by scripts/appmap.mjs, checked at each release.', routes, files, errCodes }, null, 0).replace(/^\{/, '{\n').replace(/,"(routes|files|errCodes)":/g, ',\n"$1":').replace(/\}$/, '\n}')}\n`)
console.log(`shared/appmap.json: ${routes.length} routes, ${files.length} files, ${errCodes.length} ERR_ codes`)
