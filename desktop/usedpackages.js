// Which packages the server uses, so stage.js puts those in the app and leaves out the page's: the ones
// its files load by name, and the ones they start as a program of their own, by its path in node_modules
// (ccusage, server/ccusage.js) or its name (localBin). test/suites/server.mjs asks it too.
const fs = require('node:fs')
const path = require('node:path')

const NAMED = /(?:from\s+|import\(\s*|require\(\s*)['"]((?:@[^/'"]+\/)?[^./'"][^/'"]*)/g
const STARTED = /localBin\(\s*['"]([^'"]+)/g
const BY_PATH = /['"]node_modules['"]\s*,\s*['"](@[^/'"]+)?(?:['"]\s*,\s*['"])?([^@./'"][^/'"]*)['"]/g

function usedPackages(dirs) {
  const used = new Set()
  const scan = (p) => {
    if (fs.statSync(p).isDirectory()) return fs.readdirSync(p).forEach((f) => scan(path.join(p, f)))
    if (!/\.(m?js|cjs)$|[\\/]bridge$/.test(p)) return
    const src = fs.readFileSync(p, 'utf8')
    for (const m of src.matchAll(NAMED)) used.add(m[1])
    for (const m of src.matchAll(STARTED)) used.add(m[1])
    for (const m of src.matchAll(BY_PATH)) used.add(m[1] ? `${m[1]}/${m[2]}` : m[2])
  }
  dirs.forEach(scan)
  return used
}
module.exports = { usedPackages }
