// The conversations the bots answered people in, by session id alone, one a line in
// front-desk/runs.txt: so finding a thread (find.js) leaves them out for good. A bot's own record
// says it too, but goes when the time it's kept for runs out or you delete it, while the agent's own
// log of the conversation stays on this computer.
import fs from 'node:fs'
import path from 'node:path'
import { ensureDir, writeFileAtomic } from './paths.js'
import { SESSION_ID } from '../shared/findclean.js'

export function makeRuns(file, max = 20000) {
  let ids = null
  const yours = new Set() // the conversations its runs began as a copy of: never noted for that
  const load = () => {
    if (ids) return ids
    let all = []
    try { all = fs.readFileSync(file, 'utf8').split('\n').filter((x) => SESSION_ID.test(x)) } catch { /* none yet */ }
    ids = new Set(all.slice(-max))
    if (all.length > ids.size) try { writeFileAtomic(file, `${[...ids].join('\n')}\n`, { mode: 0o600 }) } catch { /* next time */ }
    return ids
  }
  return {
    from(id) { if (id) yours.add(id) },
    add(list) {
      const have = load()
      const more = [...new Set(list)].filter((x) => typeof x === 'string' && SESSION_ID.test(x) && !have.has(x) && !yours.has(x))
      if (!more.length) return
      for (const x of more) have.add(x)
      try { ensureDir(path.dirname(file)); fs.appendFileSync(file, `${more.join('\n')}\n`, { mode: 0o600 }) } catch (e) { console.log(`Bots couldn't note a conversation as theirs: ${e.message}`) }
    },
    all: () => new Set(load()),
  }
}
