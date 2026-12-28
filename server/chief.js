// The chief of staff's folder: built from the template in chief/ into the data folder, so its
// memory (playbook, ledger, task list) is yours and never lands in the repo. The instructions are
// written for every agent that might run it: CLAUDE.md (Claude Code), AGENTS.md (Codex, OpenCode,
// Amp and others) and GEMINI.md (Gemini CLI), and rewritten each time the server starts, so an
// update reaches folders made by an older version. Your playbook, ledger and task list are copied
// once (an older folder gets the ones it lacks) and never overwritten.
import fs from 'node:fs'
import path from 'node:path'
import { ROOT, dataFile, ensureDir } from './paths.js'
import { TOKEN_FILE } from './apitoken.js'

const TEMPLATE = path.join(ROOT, 'chief')

const copyIfMissing = (from, to, you) => { if (!fs.existsSync(to)) fs.writeFileSync(to, fs.readFileSync(from, 'utf8').replaceAll('{{name}}', you)) }
// Its playbook or ledger ('playbook', 'ledger') as it's first made: with your name, or before Bridge AI
// had it; [] when it can't be read.
export const chiefTemplates = (name, cfg = {}) => { try { const t = fs.readFileSync(path.join(TEMPLATE, 'state', `${name}.md`), 'utf8'); return [String(cfg.name || '').trim(), 'the user'].filter(Boolean).map((you) => t.replaceAll('{{name}}', you)) } catch { return [] } }

// The files moved aside beside this one (its real place, and its name in the folder), the newest first:
// one is, for a moment, as Bridge AI puts it back (agentmemory.js swap).
export function asidesOf(at, file) {
  const dir = path.dirname(at)
  const named = new RegExp(`^\\.${file.replace(/\./g, '\\.')}\\.[\\w-]+\\.aside$`)
  const when = (f) => { try { return fs.statSync(f).mtimeMs } catch { return 0 } }
  try { return fs.readdirSync(dir).filter((f) => named.test(f)).map((f) => path.join(dir, f)).sort((a, b) => when(b) - when(a)) } catch { return [] }
}
// One still aside from when Bridge AI stopped, and nothing in its place: back, before a blank one is
// made there. (One that's a link to a file you keep elsewhere: there.)
function putBack(at) {
  let real = at
  try { if (fs.lstatSync(at).isSymbolicLink()) real = path.resolve(path.dirname(at), fs.readlinkSync(at)) } catch { /* not there */ }
  if (fs.existsSync(real)) return
  const [last] = asidesOf(real, path.basename(at))
  if (last) try { fs.renameSync(last, real) } catch (e) { console.log(`Couldn't put Chief of Staff's ${path.basename(at)} back: ${e.message}`) }
}

export function prepareChief(cfg = {}) {
  const dir = ensureDir(dataFile('chief'))
  ensureDir(path.join(dir, 'state'))
  ensureDir(path.join(dir, 'bin'))
  ensureDir(path.join(dir, '.claude'))
  ensureDir(path.join(dir, 'work')) // what it makes for its own tasks, a folder per task
  const you = String(cfg.name || '').trim() || 'the user'
  const body = fs.readFileSync(path.join(TEMPLATE, 'INSTRUCTIONS.md'), 'utf8').replaceAll('{{name}}', you)
  // Claude Code pulls the playbook in with an @import; other agents are told to read it.
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), body.replace('{{playbook}}', '@state/playbook.md'))
  const plain = body.replace('{{playbook}}', 'Read `state/playbook.md` now, before anything else, and follow it.')
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), plain)
  fs.writeFileSync(path.join(dir, 'GEMINI.md'), plain)
  fs.copyFileSync(path.join(TEMPLATE, 'bin', 'bridge'), path.join(dir, 'bin', 'bridge'))
  try { fs.chmodSync(path.join(dir, 'bin', 'bridge'), 0o755) } catch { /* Windows */ }
  fs.copyFileSync(path.join(TEMPLATE, '.claude', 'settings.json'), path.join(dir, '.claude', 'settings.json'))
  for (const f of ['playbook.md', 'ledger.md']) putBack(path.join(dir, 'state', f))
  copyIfMissing(path.join(TEMPLATE, 'state', 'playbook.md'), path.join(dir, 'state', 'playbook.md'), you)
  copyIfMissing(path.join(TEMPLATE, 'state', 'ledger.md'), path.join(dir, 'state', 'ledger.md'), you)
  copyIfMissing(path.join(TEMPLATE, 'state', 'tasks.md'), path.join(dir, 'state', 'tasks.md'), you)
  // The CLI reaches this server; tell it where if the port isn't the default, and where the key it
  // sends is (apitoken.js).
  fs.writeFileSync(path.join(dir, 'bin', 'bridge.json'), JSON.stringify({ url: `http://127.0.0.1:${cfg.port || 7420}`, name: you, key: TOKEN_FILE }, null, 2))
  return dir
}
