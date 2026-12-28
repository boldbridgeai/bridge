// The catalogue behind Open Models (shared/open-models.json): the open models people get most on
// Hugging Face, by makers and packagers we know, that the llama.cpp in this version of Bridge AI
// runs. sync-models.mjs --open-models makes it, every day (models-catalog.yml), so the page lists
// them all at once, offline and without asking Hugging Face anything.
//   Which: Hugging Face's list of llama.cpp packages by downloads, put together by the model they
//     are (every packager's copy counts), the newest of each dated one, the 90 most downloaded.
//     Left out: families this llama.cpp doesn't run (server/gguf.js RUNS), models that aren't for
//     chatting (they embed, translate, hear, speak or read pages), ones somebody made out of a
//     maker's, ones you have to be let in to, and those Bridge AI suggests itself (server/llm.js
//     MODELS). One on the list stays while it's among the 130 most downloaded, so the list doesn't
//     change every day.
//   Each: its name, maker and licence, when it came out, one file at about 4 bits a number (the one
//     Open Models would pick, llm.js bestFile) pinned to a version with its SHA-256, and what fits it
//     to a computer: its size, how much it reads and what it keeps of it.
// Only names and numbers are read, never a model file: the listing, a package's files, and the
// model's config.json (its layers and their sizes), turned into what its file will say of itself
// (configFacts) and put through the same sums (gguf.js factsOf). Download reads the file's own first
// bytes, as for one from a search, and checks it the same way. No key.
import { factsOf, NOT_TALK, RUNS } from '../server/gguf.js'
import { hub, licenceOf, makerOf, nameOf, REPO, REV, SHA, whoMade } from '../server/hfhub.js'

export const MOST = 90
const STAYS = 130
const PAGES = 16 // of 100 packages, by downloads
const LEAST = 0.45e9 // numbers in it: a smaller one can't hold a conversation
// Who packs models for llama.cpp with care, the first one asked first; a maker's own is next to ggml-org's.
const PACKERS = ['ggml-org', '', 'unsloth', 'bartowski', 'lmstudio-community', 'maziyarpanahi', 'mradermacher']
// Not something to talk to, or made for one narrow job, by their names and what their pages say they
// do. Those made to look at pictures (VL) too: a model here isn't given any (chatmodels.js localInfo).
const OTHER = /embed|rerank|guard|\bocr\b|\basr\b|audio|speech|\btts\b|voice|voxcpm|omni|translat|\bmt[\d.]*\b|medgemma|\btars\b|\bprm\b|reward|classif|\bvl\b|vlm|\bv\b|\d\.\dv\b|functiongemma|minicpm o\b|\bbase\b|\bfim\b/i
const JOBS = new Set(['translation', 'automatic-speech-recognition', 'text-to-speech', 'feature-extraction', 'sentence-similarity', 'text-ranking', 'text-classification', 'audio-text-to-text', 'image-to-text'])

// ---------- What it's called ----------
const SMALL = /^(\d+gb|it|instruct|chat|hf|qat|bf16|fp16|fp8|f16|gguf|mtp|preview|q\d.*)$/i
// "gemma-3-12b-it" is "Gemma 3 12B", "NVIDIA-Nemotron-3-Nano-4B-BF16" is "Nemotron 3 Nano 4B".
export function labelOf(repo) {
  const words = nameOf(repo).split(' ').filter((w, i) => !SMALL.test(w) && !(i === 0 && /^(nvidia|meta)$/i.test(w)))
  return words.map((w) => (/^[ae]?\d+(\.\d+)?[bm]$/i.test(w) ? w.toUpperCase() : /^[a-z]/.test(w) ? w[0].toUpperCase() + w.slice(1) : w)).join(' ').replace(/(\dB) (A\d)/, '$1-$2').slice(0, 80) || nameOf(repo)
}
// Which model it is, whoever packed it and however: its maker and its name, without the words that
// say how it's packed, and without a date (the newest of those is the one shown).
export const sameAs = (repo, by = makerOf(repo.split('/')[0])) => `${by}:${nameOf(repo).replace(/\bI?Q\d( [\dKMSLX]+)*\b/i, '').split(' ').filter((w) => w && !SMALL.test(w) && !/^(nvidia|meta|\d{4}|\d+gb)$/i.test(w)).join('-')}`.toLowerCase()
const dateOf = (repo) => Math.max(0, ...nameOf(repo).split(' ').filter((w) => /^\d{4}$/.test(w)).map(Number))

// ---------- What it's good at ----------
// From its makers' own page, for the families looked at (27 December 2026); one that isn't here says
// only what its name, its tags and its numbers do. Open Models words them (OpenModels.jsx GOOD).
export const GOOD = [
  [/coder|devstral|minimax|^mimo/i, ['coding']],
  [/^qwen3\.5 (0\.8|2)b/i, ['writing']],
  [/^lfm2\.5 8b/i, ['quick', 'summaries']],
  [/^qwen3\.[5-9]|^qwen[4-9]|^glm|^deepseek v[4-9]|^muse glimmer|nemotron labs cascade|^mistral small [4-9] /i, ['coding', 'reasoning']],
  [/^deepseek v3/i, ['reasoning', 'coding']],
  [/^deepseek r\d/i, ['reasoning']],
  [/^qwen3 .*thinking/i, ['reasoning']],
  [/^qwen3 next/i, ['writing', 'long']],
  [/^qwen3 /i, ['writing', 'reasoning']],
  [/^qwen2\.5 (7|14|32|72)b/i, ['writing', 'coding']],
  [/^granite [\d.]+ (30|8)b/i, ['reasoning', 'coding']],
  [/^granite/i, ['summaries', 'writing']],
  [/^lfm.*(thinking|24b)/i, ['reasoning']],
  [/^lfm2\.5/i, ['summaries']],
  [/^smollm3|nemotron 3 nano/i, ['writing', 'reasoning']],
  [/^minicpm\d/i, ['coding', 'reasoning']],
  [/nemotron 3\.5 bolt/i, ['writing', 'reasoning']],
  [/^gemma 3 /i, ['writing', 'summaries']],
]
export function goodAt({ from, tags = [], billions, context }) {
  const name = nameOf(from).replace(/^(nvidia|meta) /i, '')
  const known = GOOD.find(([re]) => re.test(name))?.[1]
  const tagged = (...l) => l.some((x) => tags.includes(x))
  const good = known ? [...known] : [
    ...(/\bcod(e|er|ing)\b|devstral|codestral|starcoder/i.test(name) || tagged('code', 'coding', 'code-generation') ? ['coding'] : []),
    ...(/think|reason|\br1\b|qwq/i.test(name) || tagged('reasoning', 'thinking') ? ['reasoning'] : []),
  ]
  if (!good.length) good.push('writing')
  // (A small one answers fast; whatever its family, it isn't the one for hard work.)
  if (billions <= 5.5 && !good.includes('quick')) good.unshift('quick')
  if (context >= 262144 && !good.includes('long')) good.push('long')
  return good.slice(0, 4)
}

// ---------- What it keeps of what it reads, from config.json ----------
const num = (v) => (Number.isFinite(v) && v >= 0 ? v : null)
// config.json said as the model's file will say it (llama.cpp's convert_hf_to_gguf.py), for factsOf.
// arch: its family, as Hugging Face has read it from the file.
export function configFacts(config, arch) {
  const top = config && typeof config === 'object' ? config : {}
  const c = top.text_config && typeof top.text_config === 'object' ? { ...top, ...top.text_config } : top.llm_config || top
  const layers = num(c.num_hidden_layers ?? c.n_layer ?? c.num_layers)
  const wide = num(c.hidden_size ?? c.n_embd)
  const heads = num(c.num_attention_heads ?? c.n_head)
  if (!arch || !layers || !wide || !heads) return null
  const kv = num(c.num_key_value_heads) ?? heads
  // (Gemma 4's layers that look all the way back have heads of their own, fewer and wider.)
  const far = num(c.num_global_key_value_heads) || kv
  const k = (name) => `${arch}.${name}`
  const meta = { 'general.architecture': arch, [k('block_count')]: layers, [k('embedding_length')]: wide, [k('context_length')]: num(c.max_position_embeddings ?? c.n_positions) || 0, [k('attention.head_count')]: heads, 'tokenizer.chat_template': 'x' }
  const each = [c.layer_types, c.layers_block_type].find((l) => Array.isArray(l) && l.length >= layers)
  // (Nemotron's says it in letters, one a layer: "*" is the one that reads back.)
  const letters = typeof c.hybrid_override_pattern === 'string' && c.hybrid_override_pattern.length >= layers ? [...c.hybrid_override_pattern].map((x) => (x === '*' ? 'attention' : 'none')) : null
  const kinds = each || letters ? (each || letters).slice(0, layers).map(String) : null
  const reads = (t) => /attention/.test(t) && !/linear/.test(t) // (the others keep a small running state)
  // One that keeps a short summary of each token instead (DeepSeek's kind): as llama.cpp keeps it.
  if (num(c.kv_lora_rank)) {
    meta[k('attention.head_count_kv')] = 1
    meta[k('attention.key_length')] = c.kv_lora_rank + (num(c.qk_rope_head_dim) || 0)
    meta[k('attention.value_length')] = c.kv_lora_rank
  } else {
    meta[k('attention.head_count_kv')] = kinds && (far !== kv || kinds.some((t) => !reads(t))) ? kinds.map((t) => (!reads(t) ? 0 : /sliding/.test(t) ? kv : far)) : kv
    if (num(c.head_dim)) { meta[k('attention.key_length')] = c.head_dim; meta[k('attention.value_length')] = c.head_dim }
  }
  if (num(c.sliding_window) && c.use_sliding_window !== false) {
    meta[k('attention.sliding_window')] = c.sliding_window
    if (kinds) meta[k('attention.sliding_window_pattern')] = kinds.map((t) => /sliding/.test(t))
  }
  if (num(c.num_kv_shared_layers)) meta[k('attention.shared_kv_layers')] = c.num_kv_shared_layers
  if (num(c.global_head_dim) && num(c.head_dim)) {
    meta[k('attention.key_length')] = c.global_head_dim; meta[k('attention.value_length')] = c.global_head_dim
    meta[k('attention.key_length_swa')] = c.head_dim; meta[k('attention.value_length_swa')] = c.head_dim
  }
  const all = num(c.num_local_experts ?? c.num_experts ?? c.n_routed_experts ?? c.moe_num_experts)
  const used = num(c.num_experts_per_tok ?? c.top_k_experts ?? c.experts_per_token ?? c.moe_top_k)
  if (all && used) { meta[k('expert_count')] = all; meta[k('expert_used_count')] = used }
  return factsOf({ meta, whole: true })
}

// A maker's own licence by the name it goes by, where its tag is an address of a kind.
const LICENCES = [[/^lfm([\d.]+)$/i, 'LFM $1'], [/^qwen-research$/i, 'Qwen Research'], [/^openmdw-([\d.]+)$/i, 'OpenMDW-$1'], [/^nvidia-(nemotron-)?open-model-license$/i, 'NVIDIA Open Model'], [/^glm-([\d.]+)$/i, 'GLM $1']]
const licenceSaid = (l) => { const x = LICENCES.find(([re]) => re.test(l)); return x ? l.replace(x[0], x[1]) : l }

// ---------- Which ones ----------
// Hugging Face's listing (its answer to /api/models, most downloaded first) as the models in it:
// [{ from, by, downloads, packages: [{ repo, rev, arch, params, context, license }] }], most
// downloaded first. already: what sameAs() makes of the ones Bridge AI suggests.
export function modelsIn(listing, { already = new Set(), runs = RUNS, notTalk = NOT_TALK } = {}) {
  const models = new Map()
  for (const m of Array.isArray(listing) ? listing : []) {
    if (typeof m?.id !== 'string' || !REPO.test(m.id) || m.gated) continue
    const tags = Array.isArray(m.tags) ? m.tags.filter((t) => typeof t === 'string') : []
    const arch = typeof m.gguf?.architecture === 'string' ? m.gguf.architecture : null
    if (!runs.has(arch) || notTalk.has(arch) || typeof m.gguf.chat_template !== 'string' || !m.gguf.chat_template) continue
    if (m.gguf.total < LEAST || JOBS.has(m.pipeline_tag) || tags.some((t) => JOBS.has(t))) continue
    // Its maker's own model, whoever packed it: not one somebody made out of it.
    const who = whoMade(m.id, tags, m.cardData)
    const from = who.from || (who.basedOn ? null : m.id)
    const owner = from?.split('/')[0]
    if (!from || makerOf(owner) === owner || OTHER.test(nameOf(from))) continue
    const key = sameAs(from)
    if (already.has(key)) continue
    const one = models.get(key) || { key, from, by: makerOf(owner), downloads: 0, packages: [] }
    one.downloads += Number.isFinite(m.downloads) ? m.downloads : 0
    if (dateOf(from) > dateOf(one.from)) one.from = from
    const packer = m.id.split('/')[0].toLowerCase()
    const place = PACKERS.indexOf(makerOf(packer) === one.by ? '' : packer)
    if (place >= 0) one.packages.push({ repo: m.id, from, place, arch, params: Number(m.gguf.total) || null, context: Number(m.gguf.context_length) || null, license: licenceOf(tags, m.cardData), downloads: m.downloads || 0 })
    models.set(key, one)
  }
  // (Of the newest version of each: a package of an older one isn't it.)
  return [...models.values()]
    .map((m) => ({ ...m, packages: m.packages.filter((p) => dateOf(p.from) === dateOf(m.from)).sort((a, b) => a.place - b.place || b.downloads - a.downloads) }))
    .filter((m) => m.packages.length)
    .sort((a, b) => b.downloads - a.downloads)
}

// ---------- Asking Hugging Face ----------
// (Asked as anybody: nothing in a request says who's asking, or for what.)
const AS = { 'user-agent': 'model-list' }
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
// JSON, or null where there's none to have (not there, or behind an agreement).
async function get(url, { tries = 4 } = {}) {
  for (let i = 0; ; i++) {
    const r = await fetch(url, { headers: AS, signal: AbortSignal.timeout(30_000) }).catch((e) => { if (i + 1 >= tries) throw e; return null })
    if (r?.ok) return { body: await r.json(), next: /<([^>]+)>;\s*rel="next"/.exec(r.headers.get('link') || '')?.[1] || null }
    if (r && [401, 403, 404].includes(r.status)) return { body: null, next: null }
    if (i + 1 >= tries) throw new Error(`${new URL(url).pathname} answered ${r?.status}`)
    // (Asked too often: when it says to come back.)
    await wait(r?.status === 429 ? (Number(/\bt=(\d+)/.exec(r.headers.get('ratelimit') || '')?.[1]) || 60) * 1000 + 1000 : 2000 * (i + 1))
  }
}
const fields = (...l) => l.map((x) => `expand[]=${x}`).join('&')
async function listing() {
  const all = []
  let url = `${hub()}/api/models?filter=gguf&apps=llama.cpp&sort=downloads&direction=-1&limit=100&${fields('gguf', 'downloads', 'gated', 'tags', 'pipeline_tag', 'cardData')}`
  for (let i = 0; i < PAGES && url; i++) {
    const { body, next } = await get(url)
    if (!Array.isArray(body)) break
    all.push(...body)
    url = next && new URL(next).origin === new URL(hub()).origin ? next : null
  }
  return all
}
const treeOf = async (repo, rev) => ((await get(`${hub()}/api/models/${repo}/tree/${rev}?recursive=true`)).body || [])
  .filter((x) => x?.type === 'file' && typeof x.path === 'string' && Number.isFinite(x.size)).map((x) => ({ path: x.path, bytes: x.size, sha256: SHA.test(x.lfs?.oid || '') ? x.lfs.oid : null }))

// One model as the catalogue has it, or { left: why } it can't be on it. was: how it is there now.
async function entryOf(m, { bestFile, sized }, was) {
  const about = (await get(`${hub()}/api/models/${m.from}?${fields('createdAt', 'tags')}`)).body
  let left = 'none of its packages has a file at about 4 bits with a checksum'
  for (const p of m.packages) {
    const page = (await get(`${hub()}/api/models/${p.repo}?${fields('sha', 'createdAt')}`)).body
    if (!REV.test(page?.sha || '')) continue
    const tree = await treeOf(p.repo, page.sha)
    const file = bestFile(tree)
    if (!file || file.rough || file.files.some((f) => !f.sha256)) continue
    // What it keeps of what it reads: its config.json, the package's own or the model's, or where
    // that's behind an agreement, the copy unsloth keeps for everyone.
    let facts = null
    for (const repo of [tree.some((x) => x.path === 'config.json') && p.repo, m.from.replace(/-GGUF$/i, ''), m.from.replace(/-\d+GB(-GGUF)?$/i, '-BF16'), `unsloth/${m.from.split('/')[1]}`]) {
      if (facts?.cache || !repo) continue
      facts = configFacts((await get(`${hub()}/${repo}/resolve/main/config.json`).catch(() => ({ body: null }))).body, p.arch)
    }
    if (!facts?.cache) return { left: 'its config.json doesn\'t say what it keeps of what it reads' }
    const bytes = file.files.reduce((n, f) => n + f.bytes, 0)
    // ("35B-A3B": 3 billion at work for each word, as its makers say; else from its experts.)
    const at = Number(/\d+(?:\.\d+)?B[- ]A(\d+(?:\.\d+)?)B/i.exec(nameOf(m.from))?.[1]) || null
    const { billions, active } = sized(bytes, p.params, facts)
    const context = facts.context || p.context
    const same = was && was.repo === p.repo && JSON.stringify(was.files) === JSON.stringify(file.files)
    const out = (about?.createdAt || page.createdAt || '').slice(0, 10)
    const packager = p.place === PACKERS.indexOf('') ? null : p.repo.split('/')[0]
    const entry = {
      label: labelOf(m.from), by: m.by, ...(packager ? { packager } : {}), from: m.from, license: licenceSaid(p.license), out, arch: p.arch,
      billions, active: at || active, ...(at ? { mix: true } : {}), context, cache: facts.cache,
      good: goodAt({ from: m.from, tags: about?.tags || [], billions, context }),
      // (The same file as before stays pinned where it was.)
      repo: p.repo, rev: same ? was.rev : page.sha, files: file.files,
    }
    const bad = problemsIn(entry)
    if (bad.length) { left = bad.join(', '); continue }
    return entry
  }
  return { left }
}

// The catalogue as it should be now: { next: { models }, changes: [words], left: [words] }. was: as it is.
export async function sync(was = { models: [] }) {
  const { MODELS, bestFile, sized } = await import('../server/llm.js')
  const already = new Set(MODELS.map((m) => sameAs(m.repo, m.by)))
  const found = modelsIn(await listing(), { already })
  if (found.length < 40) throw new Error(`Hugging Face listed ${found.length} models, which can't be right`)
  const before = new Map((was.models || []).map((m) => [sameAs(m.from), m]))
  const wanted = found.filter((m, i) => i < MOST || (i < STAYS && before.has(m.key)))
  const left = []
  const models = []
  // (Four at a time: Hugging Face takes 500 questions in five minutes from one address.)
  const queue = [...wanted]
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let m; (m = queue.shift());) {
      const e = await entryOf(m, { bestFile, sized }, before.get(m.key))
      if (e.left) left.push(`${m.from}: ${e.left}`); else models.push(e)
    }
  }))
  models.sort((a, b) => a.from.toLowerCase().localeCompare(b.from.toLowerCase(), 'en'))
  // Two of one name would be told apart by nothing: the more downloaded has it.
  const rank = new Map(wanted.map((m, i) => [m.from, i]))
  for (const [i, m] of models.entries()) {
    const twin = models.find((x, j) => j !== i && x.label === m.label && rank.get(x.from) < rank.get(m.from))
    if (twin) m.label = nameOf(m.from)
  }
  const now = new Map(models.map((m) => [sameAs(m.from), m]))
  const changes = [
    ...models.filter((m) => !before.has(sameAs(m.from))).map((m) => `+ ${m.label} (${m.by})`),
    ...[...before].filter(([k]) => !now.has(k)).map(([, m]) => `- ${m.label} (${m.by})`),
    ...models.filter((m) => { const b = before.get(sameAs(m.from)); return b && JSON.stringify(b) !== JSON.stringify(m) }).map((m) => `~ ${m.label} (${m.by})`),
  ]
  return { next: { models }, changes, left }
}

// ---------- Whether the catalogue is right (the PR gate: sync-models.mjs --check) ----------
const words = (s, n) => typeof s === 'string' && s.length > 0 && s.length <= n && !/[\u0000-\u001f\u007f<>\u200b-\u200f\u202a-\u202e\u2066-\u2069]/.test(s)
const above = (v, most) => Number.isFinite(v) && v > 0 && v <= most
export const GOODS = ['quick', 'writing', 'summaries', 'reasoning', 'coding', 'long']
function problemsIn(m, { runs = RUNS, notTalk = NOT_TALK } = {}) {
  const f = Array.isArray(m?.files) ? m.files : []
  return [
    [words(m?.label, 80), 'no name'], [words(m?.by, 48), 'no maker'], [m?.packager === undefined || words(m.packager, 48), 'an odd packager'], [words(m?.license, 60), 'no licence'],
    [REPO.test(m?.from || '') && REPO.test(m?.repo || ''), 'no repository'], [REV.test(m?.rev || ''), 'not pinned to a version'],
    [/^20\d\d-\d\d-\d\d$/.test(m?.out || ''), 'no date'], [runs.has(m?.arch) && !notTalk.has(m?.arch), `a family this llama.cpp doesn't run (${String(m?.arch).slice(0, 40)})`],
    [above(m?.billions, 1e5) && above(m?.active, 1e5) && above(m?.context, 1e8), 'no size'],
    [m?.cache && [m.cache.per, m.cache.slide, m.cache.window].every((v) => Number.isInteger(v) && v >= 0) && m.cache.per + m.cache.slide < 1e9, 'not what it keeps of what it reads'],
    [Array.isArray(m?.good) && m.good.length > 0 && m.good.every((g) => GOODS.includes(g)), 'not what it\'s good at'],
    [f.length > 0 && f.length <= 32 && f.every((x) => words(x?.name, 200) && /\.gguf$/i.test(x.name) && !/[\\/]/.test(x.name) && (x.path === undefined || (words(x.path, 300) && !x.path.includes('..') && !x.path.startsWith('/') && x.path.endsWith(`/${x.name}`))) && above(x.bytes, 5e12) && Number.isInteger(x.bytes) && SHA.test(x.sha256 || '')), 'a file without its size or checksum'],
  ].filter(([ok]) => !ok).map(([, why]) => why)
}
export function checkOpen(catalog, o) {
  const list = catalog?.models
  if (!Array.isArray(list) || list.length < 40 || list.length > STAYS) return [`open models: ${Array.isArray(list) ? list.length : 'no'} models, which can't be right`]
  const twice = (of) => { const seen = new Set(); return list.filter((m) => { const k = of(m); return seen.has(k) || !seen.add(k) }) }
  return [
    ...list.flatMap((m, i) => problemsIn(m, o).map((why) => `open models: ${String(m?.label || i).slice(0, 80)} has ${why}`)),
    ...twice((m) => m?.label).map((m) => `open models: ${m?.label} is there twice`), ...twice((m) => `${m?.repo}/${m?.files?.[0]?.name}`).map((m) => `open models: ${m?.repo} is there twice`),
  ]
}
