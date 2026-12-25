// The terminal tabs setup has something running in: a sign-in (index.js signIns) or an agent's install
// (agentsetup.js). They run in the terminal host, so they go on while Bridge AI restarts (an update,
// say); which is which is kept here (setup-tabs.json in the data folder), so it picks them up again
// instead of starting a second one beside them. Only panes, agents' and accounts' ids and where each
// is: nothing a terminal shows.
import fs from 'node:fs'
import { dataFile, writeFileAtomic } from './paths.js'

const FILE = dataFile('setup-tabs.json')
const kept = (() => { try { const j = JSON.parse(fs.readFileSync(FILE, 'utf8')); return j && typeof j === 'object' ? j : {} } catch { return {} } })()
// part: 'signIns' or 'installs'. Each a list of objects with a kind.
export const read = (part) => (Array.isArray(kept[part]) ? kept[part].filter((x) => x && typeof x === 'object' && typeof x.kind === 'string') : [])
export function write(part, list) {
  if (JSON.stringify(kept[part] || []) === JSON.stringify(list)) return
  kept[part] = list
  // (Not kept, on a full disk say: it goes on as it is, and only a restart would forget it.)
  try { writeFileAtomic(FILE, `${JSON.stringify(kept, null, 2)}\n`) } catch (e) { console.log(`Couldn't keep where setup is: ${e.code || 'it couldn\'t be written'}`) }
}
