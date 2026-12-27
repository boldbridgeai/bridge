// Which version of a CLI to take through a conversation: plain version numbers only (never a beta, a
// platform's own build or a tag), and only ones that have been out for two weeks, as for every npm
// package here, unless a person says any age will do.
import fs from 'node:fs'
import path from 'node:path'

export const PACKAGES = { claude: '@anthropic-ai/claude-code', codex: '@openai/codex' }
// What starts each, from its package's folder, when its install scripts haven't run.
const STARTS = { claude: ['cli-wrapper.cjs', 'cli.js'], codex: ['bin/codex.js'] }
export const DAYS = 14
export const PLAIN = /^(\d{1,4})\.(\d{1,4})\.(\d{1,6})$/
const parts = (v) => PLAIN.exec(v).slice(1).map(Number)
const newer = (a, b) => { const [x, y] = [parts(a), parts(b)]; return y[0] - x[0] || y[1] - x[1] || y[2] - x[2] }

// times: npm's own { version: when it came out }.
export function pick(times, { asked = null, anyAge = false, now = Date.now() } = {}) {
  if (asked != null && !PLAIN.test(asked)) throw new Error('Not a version number: give one like 2.1.354.')
  const days = (v) => Math.floor((now - Date.parse(times[v])) / 864e5)
  const out = Object.keys(times).filter((v) => PLAIN.test(v) && Number.isFinite(Date.parse(times[v]))).sort(newer)
  const version = asked ?? out.find((v) => anyAge || days(v) >= DAYS)
  if (!version || !out.includes(version)) throw new Error(asked ? `npm has no version ${asked} of it.` : `npm has no version of it that's been out for ${DAYS} days.`)
  if (!anyAge && days(version) < DAYS) throw new Error(`Version ${version} has been out for ${days(version)} days. Packages wait ${DAYS} days here before they're run: to try it anyway, say so (Any age).`)
  return { version, since: new Date(times[version]).toISOString().slice(0, 10), days: days(version) }
}
export async function pickVersion({ kind, asked = null, anyAge = false }) {
  const name = PACKAGES[kind]
  if (!name) throw new Error('Say which CLI: claude or codex.')
  if (asked != null && !PLAIN.test(asked)) throw new Error('Not a version number: give one like 2.1.354.')
  const r = await fetch(`https://registry.npmjs.org/${name.replace('/', '%2f')}`, { signal: AbortSignal.timeout(60000) })
  if (!r.ok) throw new Error(`npm didn't say which versions of ${name} there are (${r.status}). Run this again.`)
  return { package: name, ...pick((await r.json()).time || {}, { asked, anyAge }) }
}

// One npm installed into a folder: { program, version }.
export function installedIn(kind, folder) {
  if (!PACKAGES[kind]) throw new Error('Say which CLI: claude or codex.')
  const at = path.join(folder, 'node_modules', ...PACKAGES[kind].split('/'))
  let version = null
  try { version = JSON.parse(fs.readFileSync(path.join(at, 'package.json'), 'utf8')).version } catch { throw new Error(`${PACKAGES[kind]} isn't in that folder.`) }
  const program = STARTS[kind].map((f) => path.join(at, f)).find((f) => fs.existsSync(f))
  if (!program) throw new Error(`This version of ${PACKAGES[kind]} has no way to start that's known without its install scripts (${STARTS[kind].join(' or ')}).`)
  if (!PLAIN.test(version)) throw new Error('What was installed isn\'t a plain version.')
  return { program, version }
}
