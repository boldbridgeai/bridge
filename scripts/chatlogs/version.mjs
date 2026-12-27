// Which version of a CLI to take through a conversation: plain version numbers only (never a beta, a
// platform's own build or a tag), and only ones that have been out for two weeks, as for every npm
// package here, unless a person says any age will do.
//
// Antigravity CLI isn't on npm. Google's own list (MANIFEST) names its newest version and nothing
// else: no older ones, and no date. So it's always the newest, however new that is (the owner's yes,
// for this check only), and it's fetched here (download) as Google's installer does it: the program
// from the address in the list, held against the list's SHA-512.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'

export const PACKAGES = { claude: '@anthropic-ai/claude-code', codex: '@openai/codex', grok: '@xai-official/grok' }
// (antigravity.google/cli/install.sh: the list for 64-bit Linux, and where its programs are kept.)
export const MANIFEST = 'https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/linux_amd64.json'
const AGY_FILES = 'https://storage.googleapis.com/antigravity-public/antigravity-cli/'
export const KINDS = [...Object.keys(PACKAGES), 'agy']
const which = () => `Say which CLI: ${KINDS.slice(0, -1).join(', ')} or ${KINDS.at(-1)}.`
// What starts each, from its package's folder, when its install scripts haven't run.
const STARTS = { claude: ['cli-wrapper.cjs', 'cli.js'], codex: ['bin/codex.js'], grok: ['bin/grok'] }
export const DAYS = 14
export const PLAIN = /^(\d{1,4})\.(\d{1,4})\.(\d{1,6})$/
const parts = (v) => PLAIN.exec(v).slice(1).map(Number)
const newer = (a, b) => { const [x, y] = [parts(a), parts(b)]; return y[0] - x[0] || y[1] - x[1] || y[2] - x[2] }

// times: npm's own { version: when it came out }. latest: the one npm gives whoever asks for none; one
// numbered past it is its makers' own to try (Grok Build's alphas have plain numbers), so only taken
// when it's asked for.
export function pick(times, { asked = null, anyAge = false, now = Date.now(), latest = null } = {}) {
  if (asked != null && !PLAIN.test(asked)) throw new Error('Not a version number: give one like 2.1.354.')
  const days = (v) => Math.floor((now - Date.parse(times[v])) / 864e5)
  const out = Object.keys(times).filter((v) => PLAIN.test(v) && Number.isFinite(Date.parse(times[v]))).sort(newer)
  const version = asked ?? out.find((v) => (!PLAIN.test(latest || '') || newer(v, latest) >= 0) && (anyAge || days(v) >= DAYS))
  if (!version || !out.includes(version)) throw new Error(asked ? `npm has no version ${asked} of it.` : `npm has no version of it that's been out for ${DAYS} days.`)
  if (!anyAge && days(version) < DAYS) throw new Error(`Version ${version} has been out for ${days(version)} days. Packages wait ${DAYS} days here before they're run: to try it anyway, say so (Any age).`)
  return { version, since: new Date(times[version]).toISOString().slice(0, 10), days: days(version) }
}
export async function pickVersion({ kind, asked = null, anyAge = false }) {
  if (kind === 'agy') {
    if (asked != null) throw new Error('Google\'s list has only the newest version of Antigravity CLI: leave the version empty.')
    return { package: 'Antigravity CLI', version: (await newestAgy()).version }
  }
  const name = PACKAGES[kind]
  if (!name) throw new Error(which())
  if (asked != null && !PLAIN.test(asked)) throw new Error('Not a version number: give one like 2.1.354.')
  const r = await fetch(`https://registry.npmjs.org/${name.replace('/', '%2f')}`, { signal: AbortSignal.timeout(60000) })
  if (!r.ok) throw new Error(`npm didn't say which versions of ${name} there are (${r.status}). Run this again.`)
  const it = await r.json()
  return { package: name, ...pick(it.time || {}, { asked, anyAge, latest: it['dist-tags']?.latest }) }
}

// ---------- Antigravity CLI ----------
// What Google's list says: { version, url, sha512 }, or why it can't be gone by. (files: where its
// programs are kept, as an address begins.)
export function fromManifest(m, files = AGY_FILES) {
  const odd = !PLAIN.test(m?.version || '') ? 'its version isn\'t a plain number' : !String(m.url || '').startsWith(files) || !/^[\w./-]+\.tar\.gz$/.test(m.url.slice(files.length)) || m.url.includes('..') ? 'its program is somewhere else' : !/^[0-9a-f]{128}$/.test(m.sha512 || '') ? 'it has no SHA-512' : null
  if (odd) throw new Error(`Google's list of Antigravity CLI's newest version isn't as it was (${odd}), so nothing was downloaded.`)
  return { version: m.version, url: m.url, sha512: m.sha512 }
}
async function newestAgy(list = MANIFEST, files = AGY_FILES) {
  const r = await fetch(list, { redirect: 'error', signal: AbortSignal.timeout(60000) })
  if (!r.ok) throw new Error(`Google's list of Antigravity CLI's newest version didn't come (${r.status}). Run this again.`)
  return fromManifest(await r.json().catch(() => null), files)
}
// Its program into a folder: files only, nothing of it is run. Kept only if it's what the list says.
export async function download(folder, { list = MANIFEST, files = AGY_FILES } = {}) {
  const m = await newestAgy(list, files)
  const r = await fetch(m.url, { redirect: 'error', signal: AbortSignal.timeout(600000) })
  if (!r.ok) throw new Error(`Antigravity CLI ${m.version} didn't come (${r.status}). Run this again.`)
  const bytes = Buffer.from(await r.arrayBuffer())
  if (crypto.createHash('sha512').update(bytes).digest('hex') !== m.sha512) throw new Error(`What came isn't the Antigravity CLI ${m.version} that Google's list describes: its SHA-512 is another. It wasn't kept or run.`)
  const at = path.join(folder, 'agy')
  fs.mkdirSync(at, { recursive: true })
  const packed = path.join(at, 'agy.tar.gz')
  fs.writeFileSync(packed, bytes)
  try { execFileSync('tar', ['-xzf', packed, '-C', at, '--no-same-owner', 'antigravity'], { stdio: 'ignore' }) } catch { throw new Error(`Antigravity CLI ${m.version} isn't packed as it was: there's no program called antigravity in it.`) } finally { fs.rmSync(packed, { force: true }) }
  if (!fs.lstatSync(path.join(at, 'antigravity')).isFile()) throw new Error(`Antigravity CLI ${m.version} isn't packed as it was: what's called antigravity in it isn't a program.`)
  fs.renameSync(path.join(at, 'antigravity'), path.join(at, 'agy'))
  fs.chmodSync(path.join(at, 'agy'), 0o755)
  fs.writeFileSync(path.join(at, 'version.json'), JSON.stringify({ version: m.version }))
  const made = Date.parse(r.headers.get('last-modified') || '')
  return { version: m.version, filed: Number.isFinite(made) ? new Date(made).toISOString().slice(0, 10) : null }
}

// One npm installed into a folder, or download() put there: { program, version }.
export function installedIn(kind, folder) {
  if (kind === 'agy') {
    const [program, about] = ['agy', 'version.json'].map((f) => path.join(folder, 'agy', f))
    if (!fs.existsSync(program) || !fs.existsSync(about)) throw new Error('Antigravity CLI isn\'t in that folder.')
    return { program, version: JSON.parse(fs.readFileSync(about, 'utf8')).version }
  }
  if (!PACKAGES[kind]) throw new Error(which())
  const at = path.join(folder, 'node_modules', ...PACKAGES[kind].split('/'))
  let version = null
  try { version = JSON.parse(fs.readFileSync(path.join(at, 'package.json'), 'utf8')).version } catch { throw new Error(`${PACKAGES[kind]} isn't in that folder.`) }
  const program = STARTS[kind].map((f) => path.join(at, f)).find((f) => fs.existsSync(f))
  if (!program) throw new Error(`This version of ${PACKAGES[kind]} has no way to start that's known without its install scripts (${STARTS[kind].join(' or ')}).`)
  if (!PLAIN.test(version)) throw new Error('What was installed isn\'t a plain version.')
  return { program, version }
}
