#!/usr/bin/env node
// What's new on Hugging Face for Open Models, looked at every day (models-catalog.yml): the models
// people are getting now whose makers we know, held against what this version of Bridge AI can run
// (server/gguf.js) and the models it suggests (server/llm.js). It changes nothing: it says what's
// worth doing, for somebody to do.
//
//   node scripts/newmodels.mjs           the report, in Markdown
//   node scripts/newmodels.mjs --json    the same as data, for a page that shows it
//
// Asked for: Hugging Face's trending models (their names, sizes and families, no files), and the
// newest llama.cpp's own list of families. No key. Ends with 1 only when it couldn't be looked at.
// What comes back is other people's: hfhub.js holds names to what they can be.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { hub, REPO, makerOf, nameOf, whoMade, licenceOf } from '../server/hfhub.js'
import { RUNS, NOT_TALK } from '../server/gguf.js'
import { BUILD } from './llama.js'

const DAYS = 60 // how long a model is new
const plain = (s) => String(s ?? '').replace(/[^\w .,()+-]/g, '').slice(0, 100)
const words = (s) => String(s).toLowerCase().split(/[^a-z0-9.]+/).filter((w) => w && !/^(gguf|it|instruct|chat|hf|preview|bf16|fp\d+|nvidia|meta)$/.test(w)).sort().join(' ')

// found: Hugging Face's own answer. suggested: the names in Open Models' list. newest: the families
// the newest llama.cpp runs ({ tag, families }), or null when it couldn't be asked.
export function look({ found, suggested, newest, now = Date.now(), runs = RUNS, notTalk = NOT_TALK }) {
  const have = new Set(suggested.map(words))
  const models = new Map()
  for (const m of Array.isArray(found) ? found : []) {
    if (typeof m?.id !== 'string' || !REPO.test(m.id)) continue
    const tags = Array.isArray(m.tags) ? m.tags.filter((t) => typeof t === 'string') : []
    const arch = typeof m.gguf?.architecture === 'string' && /^[\w.-]{1,40}$/.test(m.gguf.architecture) ? m.gguf.architecture : null
    if (!arch || notTalk.has(arch) || typeof m.gguf.chat_template !== 'string') continue
    // Its maker's own model, whoever packed it: not one somebody made out of it.
    const who = whoMade(m.id, tags, m.cardData)
    const model = who.from || (who.basedOn ? null : m.id)
    const owner = model?.split('/')[0]
    if (!model || makerOf(owner) === owner) continue
    const since = Date.parse(m.createdAt)
    if (!(now - since < DAYS * 864e5)) continue
    const was = models.get(model)
    const downloads = Number.isFinite(m.downloads) ? m.downloads : 0
    if (was) { was.downloads += downloads; was.since = Math.min(was.since, since); continue }
    models.set(model, { model, name: nameOf(model), by: makerOf(owner), arch, license: licenceOf(tags, m.cardData), billions: Number.isFinite(m.gguf.total) ? Math.round(m.gguf.total / 1e8) / 10 : null, downloads, since })
  }
  const all = [...models.values()].map((m) => ({ ...m, since: new Date(m.since).toISOString().slice(0, 10), runs: runs.has(m.arch), ...(runs.has(m.arch) ? {} : { inNewest: newest ? newest.families.includes(m.arch) : null }), suggested: have.has(words(m.name)) }))
  return {
    looked: models.size, build: BUILD, newest: newest?.tag || null,
    cant: all.filter((m) => !m.runs), // people are getting them, and Bridge AI can't run them
    could: all.filter((m) => m.runs && !m.suggested), // it runs them, and doesn't suggest them
    // Families the newest llama.cpp has and this one doesn't.
    more: newest ? newest.families.filter((f) => !runs.has(f) && !notTalk.has(f)) : [],
  }
}

export function report(r) {
  const size = (m) => [m.by, m.billions && `${m.billions}B`, m.license, `out since ${m.since}`, `${m.downloads.toLocaleString('en-US')} downloads`].filter(Boolean).map(plain).join(', ')
  const line = (m, more = '') => `- **${plain(m.name)}** (${size(m)})${more}`
  const out = ['## New on Hugging Face', '', `${r.looked} model${r.looked === 1 ? '' : 's'} from makers we know, trending and less than ${DAYS} days old. Bridge AI has llama.cpp ${r.build}${r.newest ? `; the newest is ${plain(r.newest)}` : ''}.`, '']
  if (r.cant.length) out.push('### Bridge AI can\'t run these yet', '', ...r.cant.map((m) => line(m, `: family \`${m.arch}\`, ${m.inNewest == null ? 'and the newest llama.cpp couldn\'t be asked' : m.inNewest ? 'which the newest llama.cpp runs: update it (scripts/llama.js, and RUNS in server/gguf.js)' : 'which the newest llama.cpp doesn\'t run either'}`)), '')
  if (r.could.length) out.push('### It runs these, and doesn\'t suggest them', '', ...r.could.map((m) => line(m)), '', 'Open Models finds them in Trending and Search. To suggest one, try it first, then add it to MODELS in server/llm.js.', '')
  if (!r.cant.length && !r.could.length) out.push('Nothing to do: it runs them all, and suggests them.', '')
  if (r.more.length) out.push(`The newest llama.cpp has ${r.more.length} famil${r.more.length === 1 ? 'y' : 'ies'} more: ${r.more.map((f) => `\`${f}\``).join(', ')}.`, '')
  return out.join('\n')
}

const get = async (url) => {
  const r = await fetch(url, { headers: { 'user-agent': 'bridge-ai' }, signal: AbortSignal.timeout(30_000) })
  if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`)
  return r
}
// llama.cpp's list, at its newest release: the names in src/llama-arch.cpp.
export const familiesIn = (source) => {
  const list = /LLM_ARCH_NAMES\s*=\s*\{([\s\S]*?)\n\};/.exec(source)?.[1] || ''
  return [...list.matchAll(/LLM_ARCH_\w+,\s*"([\w.-]{1,40})"/g)].map((m) => m[1]).filter((f) => f !== 'unknown')
}
async function newestLlama() {
  const { tag_name: tag } = await (await get('https://api.github.com/repos/ggml-org/llama.cpp/releases/latest')).json()
  if (!/^[\w.-]{1,40}$/.test(tag || '')) throw new Error('llama.cpp\'s newest release has no name')
  const families = familiesIn(await (await get(`https://raw.githubusercontent.com/ggml-org/llama.cpp/${tag}/src/llama-arch.cpp`)).text())
  if (families.length < 50) throw new Error('llama.cpp\'s list of families isn\'t where it was (src/llama-arch.cpp)')
  return { tag, families }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { MODELS } = await import('../server/llm.js')
    const fields = ['gguf', 'downloads', 'tags', 'cardData', 'createdAt'].map((x) => `expand[]=${x}`).join('&')
    const [found, newest] = await Promise.all([
      get(`${hub()}/api/models?filter=gguf&apps=llama.cpp&sort=trendingScore&direction=-1&limit=100&${fields}`).then((r) => r.json()),
      newestLlama().catch((e) => { console.error(`::warning::The newest llama.cpp couldn't be looked at: ${plain(e.message)}`); return null }),
    ])
    if (!Array.isArray(found) || !found.length) throw new Error('Hugging Face had nothing trending, which can\'t be')
    const r = look({ found, suggested: MODELS.map((m) => m.label), newest })
    console.log(process.argv.includes('--json') ? JSON.stringify(r) : report(r))
    process.exit(0)
  } catch (e) {
    console.error(`Hugging Face couldn't be looked at: ${plain(e.message)}`)
    process.exit(1)
  }
}
