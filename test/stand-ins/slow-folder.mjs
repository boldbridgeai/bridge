// Folders the computer is slow to let Bridge AI look into, as macOS is while it asks you about one:
// loaded into a test's server (startKit's env: NODE_OPTIONS=--import). ~/slow-folders.json:
// { "<folder>": ms }, how long after the server started a look at that folder is answered, or until
// it's taken out of there.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const began = Date.now()
const real = fs.promises.access
const slowFor = (p) => { try { return JSON.parse(fs.readFileSync(path.join(os.homedir(), 'slow-folders.json'), 'utf8'))[p] || 0 } catch { return 0 } }
fs.promises.access = async function access(p, ...rest) {
  while (Date.now() - began < slowFor(p)) await new Promise((r) => { setTimeout(r, 100) })
  return real.call(fs.promises, p, ...rest)
}
