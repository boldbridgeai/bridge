// A stand-in for mdfind, so a test never asks this computer's Spotlight: `mdfind 'kMDItemCFBundleIdentifier
// == "<id>"'` prints the paths BRIDGE_TEST_MDFIND (a JSON file: { "<bundle id>": ["/path/A.app"] })
// gives for that id, one a line, and nothing for one it doesn't know.
const fs = require('node:fs')
const m = /kMDItemCFBundleIdentifier == "([^"]+)"/.exec(process.argv.slice(2).join(' '))
let known = {}
try { known = JSON.parse(fs.readFileSync(process.env.BRIDGE_TEST_MDFIND, 'utf8')) } catch { /* none */ }
if (m) for (const p of known[m[1]] || []) process.stdout.write(`${p}\n`)
