#!/usr/bin/env node
// Model catalog sync, offline contract checker, and optional live provider smoke tool.
//
// Usage:
//   node scripts/sync-models.mjs --check         Offline schema & retirement contract validation (PR gate).
//   node scripts/sync-models.mjs --dry-run       Fetch OpenRouter public catalog and print proposed updates.
//   node scripts/sync-models.mjs --write         Apply verified updates to shared/model-catalog.json.
//   node scripts/sync-models.mjs --live          Probe direct provider /models endpoints for any keys in env.
//   node scripts/sync-models.mjs --verify-local  Verify curated local Hugging Face GGUFs (rev, ungated, bytes, SHA-256).
//   node scripts/sync-models.mjs --open-models   What Open Models' catalogue should be now, from Hugging Face's public listing
//                                                (scripts/openmodels.mjs); with --write, shared/open-models.json is made so.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { validateCatalog } from '../shared/model-catalog.js'
import { checkOpen, sync as syncOpen } from './openmodels.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CATALOG_PATH = path.join(ROOT, 'shared', 'model-catalog.json')
const OPEN_PATH = path.join(ROOT, 'shared', 'open-models.json')
const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models'

// Map OpenRouter vendor slug prefixes to Bridge AI route IDs.
const OR_VENDOR_TO_ROUTE = {
  anthropic: 'anthropic',
  openai: 'openai',
  google: 'gemini',
  'x-ai': 'xai',
  mistralai: 'mistral',
  deepseek: 'deepseek',
  'meta-llama': 'meta',
  cohere: 'cohere',
  moonshotai: 'moonshot',
  'z-ai': 'zai',
  perplexity: 'perplexity',
}

function readCatalog() {
  return JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'))
}
const readOpen = () => { try { return JSON.parse(fs.readFileSync(OPEN_PATH, 'utf8')) } catch { return { models: [] } } }
// (A model a line: a change to one is a line of the diff.)
const openText = (o) => `{ "models": [\n${o.models.map((m) => `  ${JSON.stringify(m)}`).join(',\n')}\n] }\n`

// A retired name covers itself and its dated snapshots (gpt-4o-2024-08-06), as the server's
// livemodels.js fits has it: not another model that starts with it (gpt-4o-mini-transcribe).
const DATED = /^(\d{4}(\d{4})?|\d{4}-\d{2}-\d{2})$/
function isRetiredOn(retiredMap, route, id, now = new Date()) {
  const by = retiredMap?.[route]
  if (!by || !id) return null
  const today = now.toISOString().slice(0, 10)
  let best = null
  for (const [prefix, since] of Object.entries(by)) {
    if (id === prefix || (id.startsWith(`${prefix}-`) && DATED.test(id.slice(prefix.length + 1)))) {
      if (!best || prefix.length > best.prefix.length) best = { prefix, since }
    }
  }
  return best && best.since <= today ? best : null
}

// Offline validation of shared/model-catalog.json: schema, retirement safety, and price coverage.
export function checkCatalog(cat, now = new Date()) {
  const errors = []
  const check = validateCatalog(cat)
  if (!check.ok) errors.push(`schema invalid: ${check.errors.join('; ')}`)
  if (errors.length) return errors

  const checkNotRetired = (where, route, id) => {
    const hit = isRetiredOn(cat.retired, route, id, now)
    if (hit) errors.push(`${where}: active model ${route}:${id} is retired since ${hit.since}`)
  }

  // Every default & also model in defaults must not be retired today.
  for (const [route, def] of Object.entries(cat.defaults || {})) {
    if (route === 'vertex') {
      const list = Array.isArray(def) ? def : def?.models || []
      for (const [id] of list) {
        checkNotRetired('defaults.vertex', 'vertex', id)
        const clean = String(id).replace(/^google\//, '')
        const sub = clean.startsWith('claude-') ? 'anthropic' : 'gemini'
        checkNotRetired('defaults.vertex', sub, clean)
      }
      continue
    }
    if (def?.model) checkNotRetired(`defaults.${route}.model`, route, def.model)
    for (const m of def?.also || []) checkNotRetired(`defaults.${route}.also`, route, m)
    for (const m of def?.fixed || []) checkNotRetired(`defaults.${route}.fixed`, route, m)
    for (const m of def?.fallback || []) checkNotRetired(`defaults.${route}.fallback`, route, m)
  }

  // Speech service models must not be retired.
  for (const [svc, spec] of Object.entries(cat.speech || {})) {
    const route = svc === 'gemini' ? 'gemini' : svc === 'openai' ? 'openai' : svc === 'groq' ? 'groq' : null
    if (!route) continue
    for (const m of spec.models || []) checkNotRetired(`speech.${svc}`, route, m)
  }

  // CLI fallback models must not be retired.
  const cliRoute = { claude: 'anthropic', codex: 'openai', gemini: 'gemini', grok: 'xai', kimi: 'moonshot', vibe: 'mistral' }
  for (const [kind, list] of Object.entries(cat.cliFallbacks || {})) {
    if (kind === 'agy') {
      for (const pair of list) {
        const id = Array.isArray(pair) ? pair[0] : pair
        const r = id.startsWith('claude-') ? 'anthropic' : id.startsWith('gpt-') ? 'openai' : 'gemini'
        checkNotRetired(`cliFallbacks.agy`, r, id)
      }
      continue
    }
    const r = cliRoute[kind]
    if (!r) continue
    for (const id of list) {
      if (['opus', 'sonnet', 'haiku', 'fable', 'best', 'default'].includes(id)) continue
      checkNotRetired(`cliFallbacks.${kind}`, r, id)
    }
  }

  // A retired model's successor must not be retired itself (its picks would move to the provider's
  // default instead, silently a tier away).
  for (const [route, map] of Object.entries(cat.successors || {})) {
    for (const [from, to] of Object.entries(map || {})) checkNotRetired(`successors.${route}.${from}`, route, to)
  }

  // Price table must cover every primary direct-API default model.
  const priced = (route, id) => {
    const byRoute = cat.prices?.[route]
    if (!byRoute || typeof byRoute !== 'object') return false
    return Object.keys(byRoute).some((p) => id === p || id.startsWith(`${p}-`) || id.startsWith(`${p}:`))
  }
  for (const [route, def] of Object.entries(cat.defaults || {})) {
    if (['vertex', 'openrouter', 'together', 'fireworks', 'cerebras', 'huggingface', 'ollama', 'lmstudio', 'azure', 'bedrock'].includes(route)) continue
    const primary = def?.model || def?.fixed?.[0] || def?.fallback?.[0]
    if (primary && !priced(route, primary)) {
      errors.push(`prices: missing price entry for active default ${route}:${primary}`)
    }
  }

  return errors
}

// Fetch public OpenRouter catalog (no key needed) and propose safe metadata refreshes:
//   - cleaner display names for models already tracked in defaults / cliFallbacks / names
//   - newly published expiration_date entries into retired[route] (never retiring an active default silently)
async function syncFromOpenRouter(cat) {
  const r = await fetch(OPENROUTER_MODELS_URL, { signal: AbortSignal.timeout(20_000) })
  if (!r.ok) throw new Error(`OpenRouter HTTP ${r.status}`)
  const data = (await r.json()).data || []
  const next = JSON.parse(JSON.stringify(cat))
  const changes = []
  const warnings = []

  // Collect model ids referenced in defaults (active choices) and prices (including historical models).
  const activeTracked = new Map() // `${route}:${slug}` -> true
  const tracked = new Map() // `${route}:${slug}` -> true
  for (const [route, def] of Object.entries(cat.defaults || {})) {
    if (route === 'vertex') continue
    for (const m of [def?.model, ...(def?.also || []), ...(def?.fixed || []), ...(def?.fallback || [])].filter(Boolean)) {
      activeTracked.set(`${route}:${m}`, true)
      tracked.set(`${route}:${m}`, true)
    }
  }
  for (const [route, byRoute] of Object.entries(cat.prices || {})) {
    for (const prefix of Object.keys(byRoute || {})) tracked.set(`${route}:${prefix}`, true)
  }

  for (const m of data) {
    const rawId = String(m?.id || '')
    const slash = rawId.indexOf('/')
    if (slash < 0) continue
    const vendor = rawId.slice(0, slash)
    const slug = rawId.slice(slash + 1).replace(/:free$/, '')
    const route = OR_VENDOR_TO_ROUTE[vendor]
    if (!route || !slug) continue

    // Clean display name (strip vendor prefix like "Anthropic: Claude Opus 5.5" -> "Claude Opus 5.5")
    // for active catalog models only (keep legacy price-table ids untouched).
    const rawName = String(m.name || '').replace(/^[^:]{2,32}:\s+/, '').trim()
    if (activeTracked.has(`${route}:${slug}`) && rawName && !next.names[slug]) {
      next.names[slug] = rawName
      changes.push(`+ name ${slug} = "${rawName}"`)
    }

    // Track expiration dates if OpenRouter publishes one (YYYY-MM-DD).
    const exp = typeof m.expiration_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(m.expiration_date) ? m.expiration_date : null
    if (exp) {
      next.retired[route] ||= {}
      if (!next.retired[route][slug]) {
        // Warn if an active default has an upcoming or past expiration date so a human updates defaults in the PR.
        const def = next.defaults?.[route]
        const active = [def?.model, ...(def?.also || []), ...(def?.fixed || []), ...(def?.fallback || [])].filter(Boolean)
        if (active.includes(slug)) {
          warnings.push(`! active default ${route}:${slug} has OpenRouter expiration_date ${exp}`)
        } else if (tracked.has(`${route}:${slug}`)) {
          next.retired[route][slug] = exp
          changes.push(`+ retired ${route}:${slug} = ${exp}`)
        }
      }
    }
  }

  if (changes.length) {
    const ym = new Date().toISOString().slice(0, 7)
    if (next.asOf !== ym) {
      next.asOf = ym
      changes.push(`~ asOf = ${ym}`)
    }
  }

  return { next, changes, warnings, count: data.length }
}

// Optional live provider /models smoke checks for any API keys configured in process.env.
async function runLiveSmoke(cat) {
  const { SOURCES } = await import('../server/livemodels.js')
  const { API } = await import('../server/consult.js')
  const { MORE } = await import('../server/chatmodels.js')
  const env = process.env
  const results = []
  let failed = 0
  for (const [route, src] of Object.entries(SOURCES)) {
    const apiSpec = API[route]
    const moreSpec = MORE[route]
    const keyEnv = apiSpec?.key || moreSpec?.key
    const key = keyEnv && env[keyEnv]
    if (!key) continue
    const base = route === 'anthropic' ? 'https://api.anthropic.com' : typeof apiSpec?.base === 'function' ? apiSpec.base() : typeof moreSpec?.base === 'function' ? moreSpec.base() : (apiSpec?.base || '')
    const t0 = Date.now()
    try {
      const r = await fetch(src.url({ base, page: null }), { headers: src.headers(key), signal: AbortSignal.timeout(15_000) })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      const body = await r.json()
      const ids = src.parse(body).map((x) => x.id)
      const def = cat.defaults?.[route]
      const want = def?.model || def?.fixed?.[0] || def?.fallback?.[0] || null
      const hasDefault = !want || ids.includes(want)
      const ms = Date.now() - t0
      results.push({ route, ok: ids.length > 0 && hasDefault, count: ids.length, want, hasDefault, ms })
      if (!ids.length || !hasDefault) failed++
    } catch (e) {
      failed++
      results.push({ route, ok: false, error: e.message, ms: Date.now() - t0 })
    }
  }
  return { results, failed }
}

// Verify every curated local GGUF model in server/llm.js still exists on Hugging Face at its pinned
// revision, is ungated, and matches its pinned byte size and LFS SHA-256 checksum.
async function verifyLocalModels() {
  const { MODELS } = await import('../server/llm.js')
  const errors = []
  for (const m of MODELS) {
    try {
      const metaRes = await fetch(`https://huggingface.co/api/models/${m.repo}`, { signal: AbortSignal.timeout(15_000) })
      if (!metaRes.ok) { errors.push(`${m.id} (${m.repo}): metadata HTTP ${metaRes.status}`); continue }
      const meta = await metaRes.json()
      if (meta.gated) errors.push(`${m.id} (${m.repo}): repo became gated`)
      const treeRes = await fetch(`https://huggingface.co/api/models/${m.repo}/tree/${encodeURIComponent(m.rev)}`, { signal: AbortSignal.timeout(15_000) })
      if (!treeRes.ok) { errors.push(`${m.id} (${m.repo}@${m.rev.slice(0, 8)}): tree HTTP ${treeRes.status}`); continue }
      const tree = await treeRes.json()
      const byPath = new Map((Array.isArray(tree) ? tree : []).map((f) => [f.path, f]))
      for (const f of m.files) {
        const remote = byPath.get(f.path || f.name)
        if (!remote) { errors.push(`${m.id}: file ${f.name} missing at rev ${m.rev.slice(0, 8)}`); continue }
        if (Number(remote.size) !== f.bytes) errors.push(`${m.id}: ${f.name} size ${remote.size} !== pinned ${f.bytes}`)
        if (f.sha256 && remote.lfs?.oid !== f.sha256) errors.push(`${m.id}: ${f.name} sha256 mismatch`)
      }
    } catch (e) {
      errors.push(`${m.id} (${m.repo}): ${e.message}`)
    }
  }
  return { count: MODELS.length, errors }
}

// Run when invoked directly from the command line.
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const args = new Set(process.argv.slice(2))
  const modeCheck = args.has('--check')
  const modeWrite = args.has('--write')
  const modeLive = args.has('--live')
  const modeVerifyLocal = args.has('--verify-local')
  const modeOpen = args.has('--open-models')
  const modeDry = args.has('--dry-run') || (!modeCheck && !modeWrite && !modeLive && !modeVerifyLocal)

  // Open Models' catalogue, by itself (its first run has none to check).
  if (modeOpen) {
    const { next, changes, left } = await syncOpen(readOpen())
    console.log(`Open Models: ${next.models.length} models, ${changes.length} change(s).`)
    for (const c of changes) console.log(`  ${c}`)
    for (const l of left) console.warn(`  left out: ${l}`)
    const wrong = checkOpen(next)
    if (wrong.length) {
      console.error('Refusing to write an open model catalogue that isn\'t right:')
      for (const e of wrong) console.error(`  - ${e}`)
      process.exit(1)
    }
    if (modeWrite && changes.length) {
      fs.writeFileSync(OPEN_PATH, openText(next), 'utf8')
      console.log(`Wrote ${path.relative(ROOT, OPEN_PATH)}`)
    }
    process.exit(0)
  }

  const cat = readCatalog()
  const errors = [...checkCatalog(cat), ...checkOpen(readOpen())]
  if (errors.length) {
    console.error('Model catalog contract errors:')
    for (const e of errors) console.error(`  - ${e}`)
    process.exit(1)
  }

  if (modeCheck) {
    const priceCount = Object.values(cat.prices || {}).reduce((n, m) => n + Object.keys(m || {}).length, 0)
    console.log(`Catalog OK (asOf=${cat.asOf}, names=${Object.keys(cat.names).length}, prices=${priceCount}, open models=${readOpen().models.length})`)
  }

  if (modeDry || modeWrite) {
    const { next, changes, warnings, count } = await syncFromOpenRouter(cat)
    console.log(`Checked ${count} OpenRouter models: ${changes.length} update(s), ${warnings.length} warning(s).`)
    for (const c of changes) console.log(`  ${c}`)
    for (const w of warnings) console.warn(`  ${w}`)
    if (modeWrite && changes.length) {
      const nextErrors = checkCatalog(next)
      if (nextErrors.length) {
        console.error('Refusing to write invalid catalog:')
        for (const e of nextErrors) console.error(`  - ${e}`)
        process.exit(1)
      }
      fs.writeFileSync(CATALOG_PATH, `${JSON.stringify(next, null, 2)}\n`, 'utf8')
      console.log(`Wrote ${path.relative(ROOT, CATALOG_PATH)}`)
    }
  }

  if (modeLive) {
    const { results, failed } = await runLiveSmoke(cat)
    if (!results.length) {
      console.log('Live smoke: no provider API keys configured in environment (skipped).')
    } else {
      for (const r of results) {
        if (r.ok) console.log(`  PASS ${r.route}: ${r.count} models (${r.ms}ms)${r.want ? `, default ${r.want} present` : ''}`)
        else console.error(`  FAIL ${r.route}: ${r.error || `count=${r.count}, default ${r.want} missing`} (${r.ms}ms)`)
      }
      if (failed) process.exit(1)
    }
  }

  if (modeVerifyLocal) {
    const { count, errors: localErrors } = await verifyLocalModels()
    if (localErrors.length) {
      console.error(`Local model verification failed (${localErrors.length} issue(s) across ${count} models):`)
      for (const e of localErrors) console.error(`  - ${e}`)
      process.exit(1)
    }
    console.log(`Local models OK (${count} curated Hugging Face GGUF models verified: ungated, rev, bytes & SHA-256 match)`)
  }
}
