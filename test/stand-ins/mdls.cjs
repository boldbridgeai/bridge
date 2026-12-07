// A stand-in for mdls (Spotlight's metadata), so a test never asks this computer's Spotlight about
// its apps: for each path after the -name pairs, its bundle id, when it was added and last used, from
// BRIDGE_TEST_MDLS (a JSON file: { "Old.app": { "id": "…", "added": "ISO", "used": "ISO" } }), in
// mdls's own words, (null) for what it doesn't know.
const fs = require('node:fs')
const path = require('node:path')
const args = process.argv.slice(2)
const files = args.filter((a, i) => a !== '-name' && args[i - 1] !== '-name')
let known = {}
try { known = JSON.parse(fs.readFileSync(process.env.BRIDGE_TEST_MDLS, 'utf8')) } catch { /* none */ }
const date = (iso) => (iso ? new Date(iso).toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' +0000') : '(null)')
for (const f of files) {
  const k = known[path.basename(f)] || {}
  process.stdout.write(`kMDItemCFBundleIdentifier = ${k.id ? `"${k.id}"` : '(null)'}\nkMDItemDateAdded          = ${date(k.added)}\nkMDItemLastUsedDate       = ${date(k.used)}\n`)
}
