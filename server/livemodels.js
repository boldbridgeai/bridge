// Each model provider's own list of its models, for the ones you've saved a key for, and the models a
// provider has retired. chatmodels.js shows a provider's list wherever you pick a model (a chat,
// Models for Each Task, a bot's What Answers), and falls back on a short list of its own when there's
// no key, the provider can't be reached, or it has no list to ask (Perplexity, Z.ai).
//
// A list is asked of the provider's models endpoint with your key, kept in Bridge AI's cache folder,
// and asked again every few hours (REFRESH) in the background, so the models a provider adds show
// up by themselves and nothing waits on the provider but the first time (FIRST_MS). A new key (or
// address) asks again at once. Only models that chat are kept: no embeddings, speech, pictures,
// video or music. Each with the provider's own name for it where the list gives one (Google's,
// Anthropic's, OpenRouter's); else NAMES; else its id.
//
// A model a provider retires falls back on the provider's current model (chatmodels.js reply), and
// Settings says so (server/index.js /api/model-jobs). Retired: by the provider's own deprecation
// page (RETIRED: Google and xAI send a retired model's requests to another model of their choosing
// without a word, so this is the only way to know); by its list (OpenAI's says when each model shuts
// down); or because it said it doesn't know a model it used to, and then answered with its current
// one (learnt, kept in the data folder).
//
// Request and answer shapes from each provider's docs: platform.claude.com/docs/en/api/models/list,
// developers.openai.com/api/reference/resources/models/methods/list, aistudio.google.com/
// api-reference/models/list-models, docs.x.ai/developers/rest-api-reference/inference/models, and
// the others' at their SOURCES entry.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { cacheFile, dataFile, ensureDir, writeFileAtomic } from './paths.js'
import * as power from './power.js'
import { catalog, validateCatalog, applyCatalog, onCatalogChange } from '../shared/model-catalog.js'

export const REFRESH = 6 * 60 * 60 * 1000
export const CATALOG_REFRESH = 24 * 60 * 60 * 1000
const RETRY = 15 * 60 * 1000 // after a list that couldn't be had
const FIRST_MS = 3000 // the most the first look waits for a list
const ASK_MS = 8000
const PAGES = 5
// The most kept of one provider's list for default display, newest first (its usual model always among them).
export const MOST = 40
// Aggregator hosts serve hundreds of models: keep up to AGGREGATOR_MOST in the disk cache for search
// and capability/retirement lookups while keeping the default dropdown list at MOST.
const AGGREGATORS = new Set(['openrouter', 'together', 'fireworks', 'huggingface'])
const AGGREGATOR_MOST = 500

// Not chat models, in a provider's list (or Ollama's, LM Studio's, Bedrock's).
export const NOT_CHAT = /embed|whisper|tts|dall-e|audio|realtime|moderation|image|transcri|search|davinci|babbage|rerank|guard|vision-preview/i
// Nor these, in the big labs' lists: video, music, robots, live voice, worlds, a computer's screen,
// research agents.
const NOT_TALK = /veo|imagen|lyria|genie|banana|sora|robotics|computer-use|deep-research|native-audio|(^|-)(live|voice)(-|$)|translate|antigravity|(^|-)aqa|decision|omni/i

const day = (s) => (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null)
const when = (x) => (typeof x === 'number' ? x * (x < 1e12 ? 1000 : 1) : typeof x === 'string' ? Date.parse(x) || 0 : 0)
const bearer = (k) => ({ authorization: `Bearer ${k}` })
const rows = (j) => (Array.isArray(j) ? j : Array.isArray(j?.data) ? j.data : [])
const ids = (j) => rows(j).filter((m) => typeof m?.id === 'string').map((m) => ({ id: m.id, at: when(m.created) }))

// How each provider lists its models: url({ base, page }), headers(key), parse(json, { custom }) ->
// [{ id, label?, sees?, at?, ends?, aliases? }] (sees: it takes pictures, where the list says; at:
// when it came out, for newest first; ends: the day it shuts down), next(json) -> the next page.
export const SOURCES = {
  // GET /v1/models: { data: [{ id, created, owned_by, shutdown_date }] }, all of it at once. Only the
  // GPT and o-series models that chat (no dated snapshots, nor the ones the Responses API alone
  // serves: Codex's and the -pro ones), unless it's another server at OPENAI_BASE_URL (custom).
  openai: {
    url: ({ base }) => `${base}/models`, headers: bearer,
    parse: (j, { custom } = {}) => rows(j).filter((m) => typeof m?.id === 'string' && (custom || (/^(gpt-|o\d|chatgpt-)/.test(m.id) && !/-\d{4}-\d{2}-\d{2}$|codex|-pro(-|$)|gpt-oss/.test(m.id))))
      .map((m) => ({ id: m.id, at: when(m.created), ends: day(m.shutdown_date) })),
  },
  // GET /v1/models?limit=1000: { data: [{ id, display_name, created_at, lifecycle, capabilities:
  // { image_input: { supported } } }], has_more, last_id }, newest first; active and deprecated ones.
  anthropic: {
    url: ({ base, page }) => `${base}/v1/models?limit=1000${page ? `&after_id=${encodeURIComponent(page)}` : ''}`,
    headers: (k) => ({ 'x-api-key': k, 'anthropic-version': '2023-06-01' }),
    next: (j) => (j?.has_more && j.last_id ? j.last_id : null),
    parse: (j) => rows(j).filter((m) => typeof m?.id === 'string' && (m.type === 'model' || /^claude-/.test(m.id)) && m.lifecycle !== 'retired')
      .map((m) => ({ id: m.id, label: m.display_name, sees: m.capabilities?.image_input?.supported, at: when(m.created_at) })),
  },
  // GET /v1beta/models?pageSize=1000: { models: [{ name: 'models/…', displayName,
  // supportedGenerationMethods }], nextPageToken }. The Gemini models that write (generateContent).
  gemini: {
    url: ({ page }) => `https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`,
    headers: (k) => ({ 'x-goog-api-key': k }),
    next: (j) => j?.nextPageToken || null,
    parse: (j) => (Array.isArray(j?.models) ? j.models : []).filter((m) => /^models\/gemini-/.test(m?.name || '') && (m.supportedGenerationMethods || []).includes('generateContent'))
      .map((m) => ({ id: m.name.slice(7), label: m.displayName })),
  },
  // GET /v1/language-models: { models: [{ id, aliases, input_modalities, output_modalities, created }] },
  // the ones that chat or look at pictures (no image or video models).
  xai: {
    url: () => 'https://api.x.ai/v1/language-models', headers: bearer,
    parse: (j) => (Array.isArray(j?.models) ? j.models : []).filter((m) => typeof m?.id === 'string' && (!Array.isArray(m.output_modalities) || m.output_modalities.includes('text')))
      .map((m) => ({ id: m.id, aliases: Array.isArray(m.aliases) ? m.aliases : [], sees: Array.isArray(m.input_modalities) ? m.input_modalities.includes('image') : undefined, at: when(m.created) })),
  },
  // docs.mistral.ai/api/endpoint/models: GET /v1/models, { data: [...] } (its example a bare list):
  // { id, name, aliases, capabilities: { completion_chat, vision }, archived }.
  mistral: {
    url: ({ base }) => `${base}/models`, headers: bearer,
    parse: (j) => rows(j).filter((m) => typeof m?.id === 'string' && m.capabilities?.completion_chat !== false && !m.archived)
      .map((m) => ({ id: m.id, aliases: Array.isArray(m.aliases) ? m.aliases : [], sees: typeof m.capabilities?.vision === 'boolean' ? m.capabilities.vision : undefined, at: when(m.created) })),
  },
  // api-docs.deepseek.com/api/list-models: GET /models, { data: [{ id, name, input_modalities }] }.
  deepseek: {
    url: ({ base }) => `${base}/models`, headers: bearer,
    parse: (j) => rows(j).filter((m) => typeof m?.id === 'string').map((m) => ({ id: m.id, sees: Array.isArray(m.input_modalities) ? m.input_modalities.includes('image') : undefined })),
  },
  // console.groq.com/docs/api-reference: GET /openai/v1/models, { data: [{ id, created, active }] }.
  groq: {
    url: ({ base }) => `${base}/models`, headers: bearer,
    parse: (j) => rows(j).filter((m) => typeof m?.id === 'string' && m.active !== false).map((m) => ({ id: m.id, at: when(m.created) })),
  },
  // openrouter.ai/docs/api/api-reference/models/get-models: GET /api/v1/models, { data: [{ id, name,
  // created, architecture: { input_modalities, output_modalities }, expiration_date }] }, every
  // model of every lab (the newest MOST kept, and any by name).
  openrouter: {
    url: ({ base }) => `${base}/models`, headers: bearer,
    parse: (j) => rows(j).filter((m) => typeof m?.id === 'string' && (!Array.isArray(m.architecture?.output_modalities) || m.architecture.output_modalities.includes('text')))
      .map((m) => ({ id: m.id, label: m.name, sees: Array.isArray(m.architecture?.input_modalities) ? m.architecture.input_modalities.includes('image') : undefined, at: when(m.created), ends: day(m.expiration_date) })),
  },
  // dev.meta.ai/docs/api-reference/models/list-models: GET /v1/models, { data: [{ id, created }] },
  // newest first: the Muse models that chat (not its picture, voice or SAM models).
  meta: {
    url: ({ base }) => `${base}/models`, headers: bearer,
    parse: (j) => rows(j).filter((m) => /^muse-/.test(m?.id || '')).map((m) => ({ id: m.id, at: when(m.created) })),
  },
  // platform.kimi.ai/docs/api/list-models: GET /v1/models, { data: [{ id, created, supports_image_in }] }.
  moonshot: {
    url: ({ base }) => `${base}/models`, headers: bearer,
    parse: (j) => rows(j).filter((m) => typeof m?.id === 'string').map((m) => ({ id: m.id, sees: typeof m.supports_image_in === 'boolean' ? m.supports_image_in : undefined, at: when(m.created) })),
  },
  // Together's GET /v1/models: a bare list (its SDK), or { data }: { id, type, display_name, created }.
  together: {
    url: ({ base }) => `${base}/models`, headers: bearer,
    parse: (j) => rows(j).filter((m) => typeof m?.id === 'string' && (!m.type || ['chat', 'language', 'code'].includes(m.type))).map((m) => ({ id: m.id, label: m.display_name, at: when(m.created) })),
  },
  fireworks: { url: ({ base }) => `${base}/models`, headers: bearer, parse: ids },
  // inference-docs.cerebras.ai/api-reference/models: { data: [{ id, created }] }.
  cerebras: { url: ({ base }) => `${base}/models`, headers: bearer, parse: ids },
  // docs.cohere.com/reference/list-models: its own API, not the OpenAI-compatible one: { models:
  // [{ name, is_deprecated }], next_page_token }, the ones for chat.
  cohere: {
    url: ({ page }) => `https://api.cohere.com/v1/models?endpoint=chat&page_size=1000${page ? `&page_token=${encodeURIComponent(page)}` : ''}`, headers: bearer,
    next: (j) => j?.next_page_token || null,
    parse: (j) => (Array.isArray(j?.models) ? j.models : []).filter((m) => typeof m?.name === 'string' && !m.is_deprecated).map((m) => ({ id: m.name })),
  },
  // huggingface.co/docs/inference-providers/hub-api: { data: [{ id, architecture, providers: [{ status }] }] },
  // the models a provider serves now.
  huggingface: {
    url: () => 'https://router.huggingface.co/v1/models', headers: bearer,
    parse: (j) => rows(j).filter((m) => typeof m?.id === 'string' && (m.providers || []).some((p) => p.status === 'live'))
      .map((m) => ({ id: m.id, sees: Array.isArray(m.architecture?.input_modalities) ? m.architecture.input_modalities.includes('image') : undefined, at: when(m.created) })),
  },
}

// The names providers give their models and the models retired by their providers, from the unified
// catalog (shared/model-catalog.json, refreshed daily when online). Mutated in place on catalog
// refresh so importers keep seeing current values.
export const NAMES = { ...catalog().names }
export const nameOf = (model) => NAMES[model] || null

export const RETIRED = structuredClone(catalog().retired)
// What a retired model's picks move to, by tier (OpenAI's gpt-5-mini to its current mini): the
// catalog's successors; one with none moves to its provider's default (chatmodels.js insteadOf).
export const SUCCESSORS = structuredClone(catalog().successors || {})
onCatalogChange((next) => {
  Object.assign(NAMES, next.names)
  for (const [route, map] of Object.entries(next.retired)) RETIRED[route] = { ...(RETIRED[route] || {}), ...map }
  for (const [route, map] of Object.entries(next.successors || {})) SUCCESSORS[route] = { ...(SUCCESSORS[route] || {}), ...map }
})
// A model by its name, or a dated snapshot of it (claude-sonnet-4-20250514, grok-4-0709,
// gpt-5-mini-2025-08-07).
const fits = (name, model) => model === name || (model.startsWith(`${name}-`) && /^(\d{4}(\d{4})?|\d{4}-\d{2}-\d{2})$/.test(model.slice(name.length + 1)))
// Today on this computer, as YYYY-MM-DD.
const today = (now = new Date()) => now.toLocaleDateString('en-CA')
// The day retirements are counted from: today, unless a test's server is told another
// (BRIDGE_TEST_RETIRED_ON, test/lib/harness.mjs), so a stand-in's model doesn't retire under a
// suite when the catalog's day comes.
const retiredToday = () => (/^\d{4}-\d{2}-\d{2}$/.test(process.env.BRIDGE_TEST_RETIRED_ON || '') ? process.env.BRIDGE_TEST_RETIRED_ON : today())
// A retired model's successor in the catalog (its id), or null.
export function successorOf(route, model) {
  const m = String(model || '')
  for (const [name, next] of Object.entries(SUCCESSORS[route] || {})) if (m && fits(name, m)) return next
  return null
}

// ---------- The lists, kept ----------
const LISTS = () => cacheFile('model-lists.json')
let lists = null // route -> { fp, at, models, tried, error }
const loadLists = () => {
  if (!lists) { try { lists = JSON.parse(fs.readFileSync(LISTS(), 'utf8')) || {} } catch { lists = {} } }
  return lists
}
let saving = null
const saveSoon = () => {
  if (saving) return
  saving = setTimeout(() => {
    saving = null
    try { ensureDir(path.dirname(LISTS())); writeFileAtomic(LISTS(), JSON.stringify(lists)) } catch { /* kept in memory until the next */ }
  }, 300)
  saving.unref?.()
}
// Which key (and address) a list was for, without keeping the key: a list for another key is asked again.
const fpOf = (route, key, base) => crypto.createHash('sha256').update(`${route}\n${base || ''}\n${key}`).digest('hex').slice(0, 16)
const asking = new Map()

// Why a list couldn't be had, in words for its card: what the provider's answer meant (the key turned
// down, a limit, a problem of its own), no answer in time, or not reached.
const whyNot = (e) => (e?.name === 'TimeoutError' || e?.name === 'AbortError' ? `no answer in ${ASK_MS / 1000} s`
  : e?.status === 401 || e?.status === 403 ? 'the key was turned down'
    : e?.status === 429 ? 'asked too often; it\'s asked again later'
      : e?.status >= 500 ? 'it had a problem of its own'
        : e?.status ? 'it didn\'t give one'
          : /fetch failed|ECONN|ENOTFOUND|EAI_AGAIN/i.test(`${e?.message} ${e?.cause?.code || ''}`) ? 'not reached' : 'something went wrong asking for it')
async function ask(route, src, { key, base, custom }) {
  const out = []
  let page = null
  for (let n = 0; n < PAGES; n++) {
    const r = await fetch(src.url({ base, page }), { headers: src.headers(key), signal: AbortSignal.timeout(ASK_MS) })
    if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status })
    const j = await r.json()
    out.push(...src.parse(j, { custom }))
    page = src.next?.(j) || null
    if (!page) break
  }
  return out
}
// What's kept of a list: the models that chat, each once, newest first, at most limit (MOST by
// default), with first (the provider's usual model) at the top when it's in it.
export function tidy(models, first = null, { limit = MOST } = {}) {
  const seen = new Set()
  const keep = []
  const isFirst = (m) => !!first && (m?.id === first || !!m?.aliases?.includes(first))
  for (const m of [...models].sort((a, b) => isFirst(b) - isFirst(a))) {
    // (A name that's another's alias, as Mistral lists both: once.)
    if (!m?.id || seen.has(m.id) || NOT_CHAT.test(m.id) || NOT_TALK.test(m.id)) continue
    seen.add(m.id)
    for (const a of m.aliases || []) seen.add(a)
    keep.push({ id: m.id, ...(m.label && m.label !== m.id ? { label: String(m.label).slice(0, 80) } : {}), ...(typeof m.sees === 'boolean' ? { sees: m.sees } : {}), ...(m.at ? { at: m.at } : {}), ...(m.ends ? { ends: m.ends } : {}), ...(m.aliases?.length ? { aliases: m.aliases.slice(0, 6) } : {}) })
  }
  keep.sort((a, b) => isFirst(b) - isFirst(a) || (b.at || 0) - (a.at || 0))
  return keep.slice(0, limit)
}

// The models a provider lists for this key now ([{ id, label?, sees?, ends?, aliases? }]), or null
// when there's none to show: no key, no list to ask, not had yet (waited for up to FIRST_MS the
// first time), or it couldn't be had (why kept for kept()). A list older than REFRESH is
// still given while it's asked again in the background. base: the address it's asked at (OpenAI's
// can be another server: custom). first: the provider's usual model, kept at the top.
export async function listOf(route, { key, base = '', custom = false, first = null, wait = FIRST_MS } = {}) {
  const src = SOURCES[route]
  if (!src || !key) return null
  const all = loadLists()
  const fp = fpOf(route, key, base)
  const had = all[route]?.fp === fp ? all[route] : null
  // (On battery, every 18 hours rather than 6: power.js.)
  const due = !had || (Date.now() - (had.at || 0) > power.every(REFRESH) && Date.now() - (had.tried || 0) > RETRY)
  if (due && !asking.has(route)) {
    const p = ask(route, src, { key, base, custom })
      .then((models) => {
        const full = AGGREGATORS.has(route) ? tidy(models, first, { limit: AGGREGATOR_MOST }) : null
        all[route] = { fp, at: Date.now(), tried: Date.now(), models: full ? full.slice(0, MOST) : tidy(models, first), ...(full && full.length > MOST ? { all: full } : {}) }
      })
      .catch((e) => { all[route] = { ...(had || { fp }), fp, tried: Date.now(), error: whyNot(e) } })
      .finally(() => { asking.delete(route); saveSoon() })
    asking.set(route, p)
  }
  const now = all[route]?.fp === fp ? all[route] : null
  if (now?.models?.length) return now.models
  if (!asking.has(route) || !wait) return null
  await Promise.race([asking.get(route), new Promise((r) => setTimeout(r, wait).unref?.())])
  const got = all[route]?.fp === fp ? all[route] : null
  return got?.models?.length ? got.models : null
}
// A provider's list as it was last asked, for its card in Settings › Model Providers to say: { at
// (when it was had), models, error (why the last ask failed), tried }, or null when it hasn't been.
export function kept(route) {
  const l = SOURCES[route] ? loadLists()[route] : null
  return l ? { at: l.at || null, models: l.models || [], error: l.error || null, tried: l.tried || null } : null
}
// Every cached model for a provider (for aggregators, up to AGGREGATOR_MOST; else the kept list).
export function allListed(route) {
  const l = loadLists()[route]
  return l?.all || l?.models || []
}
// A model's entry in a provider's kept list (by its id, or an alias of it), or null.
export function listed(route, model) {
  const l = allListed(route)
  return l.find((m) => m.id === model || m.aliases?.includes(model)) || null
}

// ---------- AWS Bedrock model list cache (6h TTL, battery-aware) ----------
const BEDROCK_FILE = () => cacheFile('bedrock-models.json')
let bedrockMem = null // { fp, at, tried, models }
let bedrockInflight = null
const loadBedrock = () => {
  if (!bedrockMem) { try { bedrockMem = JSON.parse(fs.readFileSync(BEDROCK_FILE(), 'utf8')) || null } catch { bedrockMem = null } }
  return bedrockMem
}
export function keptBedrock() {
  return loadBedrock()?.models || []
}
export async function cachedBedrock(fp, fetcher, { wait = FIRST_MS } = {}) {
  const had = loadBedrock()?.fp === fp ? loadBedrock() : null
  const due = !had || (Date.now() - (had.at || 0) > power.every(REFRESH) && Date.now() - (had.tried || 0) > RETRY)
  if (due && !bedrockInflight) {
    bedrockInflight = Promise.resolve().then(fetcher)
      .then((models) => {
        bedrockMem = { fp, at: Date.now(), tried: Date.now(), models: Array.isArray(models) ? models : [] }
        try { ensureDir(path.dirname(BEDROCK_FILE())); writeFileAtomic(BEDROCK_FILE(), JSON.stringify(bedrockMem)) } catch { /* in-memory only */ }
      })
      .catch(() => { bedrockMem = { ...(had || { fp, models: [] }), fp, tried: Date.now() } })
      .finally(() => { bedrockInflight = null })
  }
  if (had?.models?.length) return had.models
  if (bedrockInflight && wait > 0) await Promise.race([bedrockInflight, new Promise((r) => setTimeout(r, wait).unref?.())])
  return loadBedrock()?.fp === fp ? loadBedrock().models || [] : []
}

// ---------- Daily catalog refresh (shared/model-catalog.json on GitHub, battery-aware) ----------
const CATALOG_CACHE = () => cacheFile('model-catalog.json')
const catalogUrl = () => (process.env.BRIDGE_MODEL_CATALOG_URL !== undefined
  ? process.env.BRIDGE_MODEL_CATALOG_URL
  : 'https://raw.githubusercontent.com/boldbridgeai/bridge/main/shared/model-catalog.json')
let catalogState = { at: 0, tried: 0, loaded: false }
let catalogInflight = null
let catalogTimer = null

export function loadCachedCatalog() {
  if (catalogState.loaded) return false
  catalogState.loaded = true
  try {
    const raw = JSON.parse(fs.readFileSync(CATALOG_CACHE(), 'utf8'))
    const data = raw?.catalog || raw
    if (validateCatalog(data).ok && data.asOf >= catalog().asOf) {
      applyCatalog(data)
      catalogState.at = Number(raw?.at) || 0
      catalogState.tried = Number(raw?.tried) || catalogState.at
      return true
    }
  } catch { /* no cache yet or corrupt: stay on bundled catalog */ }
  return false
}

export async function refreshCatalog({ force = false, url: customUrl = null } = {}) {
  loadCachedCatalog()
  const url = customUrl ?? catalogUrl()
  if (!url || (!customUrl && !process.env.BRIDGE_MODEL_CATALOG_URL && process.env.BRIDGE_TEST_GITHUB_LOG)) return { ok: false, skipped: true }
  const due = force || (Date.now() - catalogState.at > power.every(CATALOG_REFRESH) && Date.now() - catalogState.tried > RETRY)
  if (!due) return { ok: true, cached: true, asOf: catalog().asOf }
  if (catalogInflight) return catalogInflight
  catalogInflight = (async () => {
    catalogState.tried = Date.now()
    try {
      const r = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(ASK_MS) })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      const j = await r.json()
      const check = validateCatalog(j)
      if (!check.ok) throw new Error(`Invalid catalog: ${check.errors.slice(0, 3).join('; ')}`)
      applyCatalog(j)
      catalogState.at = Date.now()
      try { ensureDir(path.dirname(CATALOG_CACHE())); writeFileAtomic(CATALOG_CACHE(), JSON.stringify({ at: catalogState.at, tried: catalogState.tried, catalog: j })) } catch { /* in-memory only */ }
      return { ok: true, asOf: j.asOf }
    } catch (e) {
      return { ok: false, error: whyNot(e) }
    } finally {
      catalogInflight = null
    }
  })()
  return catalogInflight
}

export function startCatalogRefresh({ enabled = () => true } = {}) {
  loadCachedCatalog()
  if (catalogTimer) return
  if (!catalogUrl() || (!process.env.BRIDGE_MODEL_CATALOG_URL && process.env.BRIDGE_TEST_GITHUB_LOG)) return
  const tick = () => { if (enabled()) refreshCatalog().catch(() => {}) }
  setTimeout(tick, 30_000).unref?.()
  catalogTimer = setInterval(tick, 60 * 60 * 1000)
  catalogTimer.unref?.()
}

// ---------- Retired ----------
const GONE = () => dataFile('models-retired.json')
let gone = null // 'route:model' -> { at, said }
const loadGone = () => {
  if (!gone) { try { gone = JSON.parse(fs.readFileSync(GONE(), 'utf8')) || {} } catch { gone = {} } }
  return gone
}
// Whether a provider has retired a model: { since: 'YYYY-MM-DD' or null, how: 'known' (its
// deprecation page), 'listed' (its list says it has shut down) or 'refused' (it said it doesn't know
// it) }, else null. now: the day to ask about (a Date), else today (retiredToday).
export function retired(route, model, now = null) {
  const m = String(model || '')
  if (!m) return null
  const t = now ? today(now) : retiredToday()
  for (const [name, d] of Object.entries(RETIRED[route] || {})) if (fits(name, m) && d <= t) return { since: d, how: 'known' }
  const l = listed(route, m)
  if (l?.ends && l.ends <= t) return { since: l.ends, how: 'listed' }
  const g = loadGone()[`${route}:${m}`]
  if (g) return { since: day(g.at), how: 'refused' }
  return null
}
// A provider said it doesn't know a model (HTTP 404, "model not found"), and its current model then
// answered: the first is gone, from now on. said: its words.
export function learnGone(route, model, said = '') {
  const all = loadGone()
  const k = `${route}:${model}`
  if (all[k]) return
  all[k] = { at: new Date().toISOString(), said: String(said || '').slice(0, 200) }
  try { ensureDir(path.dirname(GONE())); writeFileAtomic(GONE(), JSON.stringify(all, null, 1)) } catch { /* kept until Bridge AI stops */ }
}
// What a provider says when it doesn't know a model: a 404, or a 400 that says so (in its own words,
// kept as the error's detail: chatmodels.js failed).
export const unknownModel = (e) => e?.failure === 'fail.model.unknown' || e?.status === 404 || (e?.status === 400 && /model[_ ]not[_ ]found|does not exist|no longer (available|supported)|not supported|has been (deprecated|retired|discontinued)|decommissioned|unknown model|invalid model/i.test(`${e?.message || ''} ${e?.detail || ''}`))
