// Offline provider & model catalog contract checks (PR-blocking, no network, no browser):
// validates shared/model-catalog.json schema, fails if any active default/speech/CLI fallback model
// is retired today, verifies cross-file registry parity (providers.js, chatmodels.js, livemodels.js,
// prices.js, agents.js, providerCatalog.js), checks key-test vs live-list endpoint alignment, tests
// Bedrock 6h disk caching, aggregator full-list search, daily catalog refresh + bad-schema rejection,
// and runs scripts/sync-models.mjs --check.
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { execFileSync } from 'node:child_process'
import { checks, OUT, ROOT } from '../lib/harness.mjs'

const { ok, done } = checks('provider-contracts')

const kitHome = path.join(OUT, 'kits', 'provider-contracts')
fs.rmSync(kitHome, { recursive: true, force: true })
fs.mkdirSync(path.join(kitHome, 'cache'), { recursive: true })
// Pre-seed model-lists.json before livemodels.js loads its cache so dynamic MORE providers and
// aggregator full-list search can be tested cleanly in-process.
const seedNow = Date.now()
const bigOpenRouter = Array.from({ length: 55 }, (_, i) => ({
  id: i === 50 ? 'meta-llama/rare-llama-70b-instruct' : `vendor/model-${i}`,
  label: i === 50 ? 'Rare Llama 70B Instruct' : `Model ${i}`,
}))
fs.writeFileSync(path.join(kitHome, 'cache', 'model-lists.json'), JSON.stringify({
  together: { at: seedNow, tried: seedNow, models: [{ id: 'meta-llama/Llama-4-Maverick', label: 'Llama 4 Maverick' }, { id: 'Qwen/Qwen3-235B', label: 'Qwen3 235B' }] },
  fireworks: { at: seedNow, tried: seedNow, models: [{ id: 'accounts/fireworks/models/deepseek-v4', label: 'DeepSeek V4' }] },
  cerebras: { at: seedNow, tried: seedNow, models: [{ id: 'llama-4-scout-17b', label: 'Llama 4 Scout' }] },
  huggingface: { at: seedNow, tried: seedNow, models: [{ id: 'Qwen/Qwen3-Coder', label: 'Qwen3 Coder' }] },
  openrouter: { at: seedNow, tried: seedNow, models: bigOpenRouter.slice(0, 40), all: bigOpenRouter },
}))
process.env.BRIDGE_HOME = kitHome

const catalogMod = await import('../../shared/model-catalog.js')
const agents = await import('../../server/agents.js')
const consult = await import('../../server/consult.js')
const lm = await import('../../server/livemodels.js')
const cm = await import('../../server/chatmodels.js')
const prices = await import('../../server/prices.js')
const speech = await import('../../server/speech.js')
const providers = await import('../../server/providers.js')
const syncMod = await import('../../scripts/sync-models.mjs')

const bundled = catalogMod.BUNDLED_CATALOG

// ---------- 1. Catalog schema validation ----------
{
  const good = catalogMod.validateCatalog(bundled)
  ok(good.ok === true, 'bundled shared/model-catalog.json passes schema validation', good)
  const bad1 = catalogMod.validateCatalog({ asOf: 'nope' })
  const bad2 = catalogMod.validateCatalog({ ...bundled, retired: { openai: { 'gpt-1': 'not-a-date' } } })
  const bad3 = catalogMod.validateCatalog({ ...bundled, prices: { openai: { 'gpt-1': [-1, 2, 0] } } })
  ok(!bad1.ok && !bad2.ok && !bad3.ok, 'validateCatalog rejects missing fields, bad retirement dates, and negative prices', { bad1, bad2, bad3 })
  const syncErrors = syncMod.checkCatalog(bundled)
  ok(syncErrors.length === 0, 'scripts/sync-models.mjs checkCatalog reports zero contract violations', syncErrors)
}

// ---------- 2. Zero active defaults retired today ----------
{
  const today = new Date()
  const retiredHits = []
  const assertAlive = (where, route, id) => {
    const r = lm.retired(route, id, today)
    if (r) retiredHits.push(`${where}: ${route}:${id} retired since ${r.since}`)
  }

  for (const [route, spec] of Object.entries(consult.API)) {
    assertAlive(`consult.API.${route}.model`, route, spec.model)
    for (const m of spec.also || []) assertAlive(`consult.API.${route}.also`, route, m)
  }
  for (const [route, spec] of Object.entries(cm.MORE)) {
    for (const m of spec.fixed || []) assertAlive(`chatmodels.MORE.${route}.fixed`, route, m)
    for (const m of spec.fallback || []) assertAlive(`chatmodels.MORE.${route}.fallback`, route, m)
  }
  for (const [id] of cm.VERTEX_MODELS) {
    assertAlive('chatmodels.VERTEX_MODELS', 'vertex', id)
    const bare = id.replace(/^google\//, '')
    assertAlive('chatmodels.VERTEX_MODELS', bare.startsWith('claude-') ? 'anthropic' : 'gemini', bare)
  }
  for (const [svc, spec] of Object.entries(speech.SERVICES)) {
    const route = svc === 'gemini' ? 'gemini' : svc === 'openai' ? 'openai' : svc === 'groq' ? 'groq' : null
    if (!route) continue
    for (const m of spec.models || []) assertAlive(`speech.SERVICES.${svc}`, route, m)
  }
  const cliRoute = { claude: 'anthropic', codex: 'openai', gemini: 'gemini', grok: 'xai', 'grok-cli': 'xai', kimi: 'moonshot', vibe: 'mistral' }
  for (const ad of agents.AGENTS) {
    if (ad.kind === 'agy') {
      for (const id of ad.models || []) {
        const r = id.startsWith('claude-') ? 'anthropic' : id.startsWith('gpt-') ? 'openai' : 'gemini'
        assertAlive('agents.AGENTS.agy', r, id)
      }
      continue
    }
    const r = cliRoute[ad.kind]
    if (!r) continue
    for (const id of ad.models || []) {
      if (['opus', 'sonnet', 'haiku', 'fable', 'best', 'default'].includes(id)) continue
      assertAlive(`agents.AGENTS.${ad.kind}`, r, id)
    }
  }
  ok(retiredHits.length === 0, 'no active default, speech, or CLI fallback model is retired today', retiredHits)
}

// ---------- 2b. A day past every retirement date: every task still has a model ----------
// The catalog walked a day past each date it retires a model on (past and future), so a date that
// comes leaves nothing empty (as OpenAI's gpt-5 models' 11 December 2026 did for a list with only
// those in it): no default, short list, speech or CLI model retired by then, a successor that isn't,
// each provider still offering a model even when its own list has only retired ones, and every
// retired model's picks answering with another.
{
  const days = [...new Set(Object.values(bundled.retired).flatMap((m) => Object.values(m)))].sort()
  const after = (d) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10) }
  const was = process.env.BRIDGE_TEST_RETIRED_ON
  const empty = []
  const catalogErrors = []
  for (const d of days.map(after)) {
    for (const e of syncMod.checkCatalog(bundled, new Date(`${d}T12:00:00Z`))) catalogErrors.push(`${d}: ${e}`)
    process.env.BRIDGE_TEST_RETIRED_ON = d
    const routes = [
      ...Object.entries(consult.API).filter(([, a]) => !a.local).map(([route, a]) => [route, a.model, a.also || []]),
      ...Object.entries(cm.MORE).filter(([, m]) => m.fixed || m.fallback).map(([route, m]) => [route, (m.fixed || m.fallback)[0], (m.fixed || m.fallback).slice(1)]),
    ]
    for (const [route, first, short] of routes) {
      const gone = Object.keys(bundled.retired[route] || {}).map((id) => ({ id }))
      const l = cm.offered(route, gone.length ? gone : null, { first, short })
      if (!l.length) empty.push(`${d}: ${route} offers no model`)
      for (const m of l) if (lm.retired(route, m.id)) empty.push(`${d}: ${route} offers ${m.id}, retired`)
      if (first && !cm.insteadOf(route)) empty.push(`${d}: ${route} has no current model for a retired pick to answer with`)
      for (const { id } of gone) {
        if (!lm.retired(route, id)) continue
        const g = cm.retiredInfo(`${route}:${id}`)
        if (first && (!g?.instead || lm.retired(route, g.instead.split(':').slice(1).join(':')))) empty.push(`${d}: a pick of ${route}:${id} has nothing to answer with`)
      }
    }
    if (!cm.insteadOf('vertex')) empty.push(`${d}: Vertex AI has no current model`)
  }
  process.env.BRIDGE_TEST_RETIRED_ON = was
  ok(days.length > 0 && catalogErrors.length === 0, `a day past each of the catalog's ${days.length} retirement dates (the last ${days.at(-1)}): no default, short list, successor, speech or CLI model retired`, catalogErrors)
  ok(empty.length === 0, 'and every provider still offers a model, even with only retired ones in its own list, and every retired pick answers with another', empty)
  const succ = Object.entries(bundled.successors || {}).flatMap(([route, map]) => Object.entries(map).map(([from, to]) => ({ route, from, to })))
  ok(succ.length > 0 && succ.every(({ route, from, to }) => bundled.retired[route]?.[from] && (bundled.names[to] || bundled.prices[route]?.[to])), 'each successor is for a model the catalog retires, and is one it knows (named or priced)', succ)
  // The tiers, by the catalog's prices: a successor is in its provider's short list, a pricier
  // retired model's never cheaper than a cheaper one's, and it's the first there at its price (a new
  // model at the same price, as GPT-6.3 Astra is GPT-6.2 Astra's, goes ahead of it and takes its
  // successors).
  const tiers = []
  for (const [route, map] of Object.entries(bundled.successors || {})) {
    const short = [consult.API[route]?.model, ...(consult.API[route]?.also || [])].filter(Boolean)
    const pairs = Object.entries(map).map(([from, to]) => ({ from, to, was: prices.priceOf(route, from), now: prices.priceOf(route, to) }))
    for (const { from, to, was, now } of pairs) {
      if (!short.includes(to)) tiers.push(`${route}:${from} -> ${to}: not in its short list`)
      if (!was || !now) { tiers.push(`${route}:${from} -> ${to}: not priced`); continue }
      const ahead = short.slice(0, short.indexOf(to)).find((x) => { const p = prices.priceOf(route, x); return p && p.in === now.in && p.out === now.out })
      if (ahead) tiers.push(`${route}:${from} -> ${to}: ${ahead} is ahead of it at the same price`)
    }
    const up = pairs.filter((x) => x.was && x.now).sort((a, b) => a.was.in - b.was.in || a.was.out - b.was.out)
    for (let i = 1; i < up.length; i++) if (up[i].now.in < up[i - 1].now.in) tiers.push(`${route}:${up[i].from} -> ${up[i].to} is cheaper than ${up[i - 1].from} -> ${up[i - 1].to}`)
  }
  ok(tiers.length === 0, 'each successor is its tier\'s current model, by price: in the short list, the tiers in order, and the first there at its price', tiers)
}

// ---------- 3. Cross-file registry parity ----------
{
  const missingChat = providers.PROVIDERS.filter((p) => p.group !== 'speech' && !providers.CHAT.has(p.id)).map((p) => p.id)
  ok(missingChat.length === 0, 'every non-speech provider in providers.PROVIDERS has an entry in providers.CHAT', missingChat)

  const agentKinds = agents.AGENTS.map((a) => a.kind)
  const missingDetect = agentKinds.filter((k) => typeof providers.DETECT[k] !== 'function')
  const missingHints = agentKinds.filter((k) => !providers.HINTS[k])
  ok(missingDetect.length === 0 && missingHints.length === 0, 'every built-in agent in AGENTS has DETECT and HINTS in providers.js', { missingDetect, missingHints })

  // Check src/components/settings/providerCatalog.js AGENT_LABEL covers every built-in agent.
  const pcSrc = fs.readFileSync(path.join(ROOT, 'src', 'components', 'settings', 'providerCatalog.js'), 'utf8')
  const missingUiLabels = agentKinds.filter((k) => !new RegExp(`\\b${k}'?\\s*:`).test(pcSrc))
  ok(missingUiLabels.length === 0, 'every built-in agent has an AGENT_LABEL in providerCatalog.js', missingUiLabels)

  const kindSet = new Set(agentKinds)
  const badAgentRefs = []
  for (const p of providers.PROVIDERS) {
    for (const ak of p.agents || []) if (!kindSet.has(ak)) badAgentRefs.push(`${p.id}->${ak}`)
  }
  const byId = Object.fromEntries(providers.PROVIDERS.map((p) => [p.id, p]))
  ok(badAgentRefs.length === 0
    && byId.gemini?.agents?.includes('agy')
    && byId.mistral?.agents?.includes('vibe')
    && byId.moonshot?.agents?.includes('kimi')
    && /Kimi K3/i.test(byId.moonshot?.description || ''),
  'provider->agent references are valid, link agy/vibe/kimi, and Moonshot description names Kimi K3',
  { badAgentRefs, gemini: byId.gemini?.agents, mistral: byId.mistral?.agents, moonshot: byId.moonshot })
}

// ---------- 4. Key-test vs live-list endpoint alignment ----------
{
  const byId = Object.fromEntries(providers.PROVIDERS.map((p) => [p.id, p]))
  const hostOf = (url) => { try { return new URL(url).host } catch { return null } }
  const mismatches = []
  for (const [id, src] of Object.entries(lm.SOURCES)) {
    const p = byId[id]
    if (!p?.test) continue
    const apiSpec = consult.API[id]
    const moreSpec = cm.MORE[id]
    const keyEnv = apiSpec?.key || moreSpec?.key || p.fields?.[0]?.env
    const base = id === 'anthropic' ? 'https://api.anthropic.com' : typeof apiSpec?.base === 'function' ? apiSpec.base() : typeof moreSpec?.base === 'function' ? moreSpec.base() : (apiSpec?.base || '')
    const tUrl = p.test({ ...(keyEnv ? { [keyEnv]: 'test-key' } : {}) })?.url
    const lUrl = src.url({ base, page: null })
    const th = hostOf(tUrl), lh = hostOf(lUrl)
    const sameDomain = th === lh || (id === 'huggingface' && th === 'huggingface.co' && lh === 'router.huggingface.co')
    if (!sameDomain) mismatches.push(`${id}: test=${tUrl} vs live=${lUrl}`)
  }
  const xaiTest = byId.xai.test({ XAI_API_KEY: 'k' })
  const azV1 = byId.azure.test({ AZURE_OPENAI_API_KEY: 'k', AZURE_OPENAI_ENDPOINT: 'https://demo.openai.azure.com' })
  const azDated = byId.azure.test({ AZURE_OPENAI_API_KEY: 'k', AZURE_OPENAI_ENDPOINT: 'https://demo.openai.azure.com', OPENAI_API_VERSION: '2024-10-21' })
  ok(mismatches.length === 0
    && xaiTest.url === 'https://api.x.ai/v1/language-models'
    && azV1.url === 'https://demo.openai.azure.com/openai/v1/models'
    && azDated.url === 'https://demo.openai.azure.com/openai/models?api-version=2024-10-21',
  'provider key-test URLs align with live-list & chat endpoints (including xAI and Azure v1/dated)',
  { mismatches, xaiTest, azV1, azDated })
}

// ---------- 5. Prices coverage ----------
{
  ok(prices.AS_OF === bundled.asOf, 'prices.AS_OF matches shared/model-catalog.json asOf', { prices: prices.AS_OF, catalog: bundled.asOf })
  const unpriced = []
  for (const [route, spec] of Object.entries(consult.API)) {
    if (route === 'openrouter' || route === 'local' || !spec.model) continue
    const hit = prices.priceOf(route, spec.model)
    if (!hit || !(hit.in > 0 && hit.out > 0)) unpriced.push(`${route}:${spec.model}`)
  }
  for (const route of ['moonshot', 'cohere', 'zai']) {
    const first = cm.MORE[route].fixed?.[0] || cm.MORE[route].fallback?.[0]
    const hit = prices.priceOf(route, first)
    if (!hit || !(hit.in > 0 && hit.out > 0)) unpriced.push(`${route}:${first}`)
  }
  ok(unpriced.length === 0, 'every active direct-API and static MORE default model has a valid price', unpriced)
  // And every other model in a key's short list, so what one of them costs is never left out of Usage.
  const shortUnpriced = []
  for (const [route, spec] of Object.entries(consult.API)) {
    if (route === 'openrouter' || route === 'local') continue
    for (const m of spec.also || []) { const hit = prices.priceOf(route, m); if (!hit || !(hit.in > 0 && hit.out > 0)) shortUnpriced.push(`${route}:${m}`) }
  }
  for (const [route, spec] of Object.entries(cm.MORE)) {
    for (const m of [...(spec.fixed || []), ...(spec.fallback || [])]) { const hit = prices.priceOf(route, m); if (!hit || !(hit.in > 0 && hit.out > 0)) shortUnpriced.push(`${route}:${m}`) }
  }
  ok(shortUnpriced.length === 0, 'every model in a key\'s short list has a price too', shortUnpriced)
  const astra = prices.priceOf('openai', 'gpt-6.3-astra')
  ok(astra?.in === 8 && astra.out === 40 && astra.cached === 0.4 && prices.costOf('openai', 'gpt-6.3-astra', { in: 1e6, cached: 5e5, out: 1e6 }) === 44.2,
    'GPT-6.3 Astra at OpenAI\'s list prices ($8 in, $0.40 cached, $40 out per million tokens), and an answer\'s cost from them', astra)
}

// ---------- 6. chatmodels.insteadOf coverage & skip logic ----------
{
  const apiMissing = Object.entries(consult.API).filter(([r, spec]) => r !== 'local' && spec.model && !cm.insteadOf(r)).map(([r]) => r)
  const staticMore = ['moonshot', 'cohere', 'zai'].filter((r) => !cm.insteadOf(r))
  const vtx = cm.insteadOf('vertex')
  const skipped = cm.insteadOf('anthropic', consult.API.anthropic.model)
  ok(apiMissing.length === 0 && staticMore.length === 0 && vtx?.startsWith('vertex:') && skipped && skipped !== `anthropic:${consult.API.anthropic.model}`,
    'insteadOf covers all consult.API routes, vertex, and static MORE providers and skips the failed model',
    { apiMissing, staticMore, vtx, skipped })

  // Dynamic MORE providers (together, fireworks, cerebras, huggingface) + azure + bedrock.
  const prevAz = process.env.AZURE_OPENAI_DEPLOYMENTS
  const prevOr = process.env.OPENROUTER_API_KEY
  process.env.AZURE_OPENAI_DEPLOYMENTS = 'gpt-6.2-sol, gpt-6.1-terra'
  process.env.OPENROUTER_API_KEY = 'sk-or-test'
  // Populate Bedrock 6h disk cache.
  let bedrockCalls = 0
  const b1 = await lm.cachedBedrock('us-east-1:test', async () => {
    bedrockCalls++
    return [{ id: 'anthropic.claude-opus-5-5-v1:0', label: 'Claude Opus 5.5' }, { id: 'amazon.nova-pro-v1:0', label: 'Nova Pro' }]
  })
  const b2 = await lm.cachedBedrock('us-east-1:test', async () => {
    bedrockCalls++
    return []
  })
  const dynMore = {
    together: cm.insteadOf('together'),
    togetherSkip: cm.insteadOf('together', 'meta-llama/Llama-4-Maverick'),
    fireworks: cm.insteadOf('fireworks'),
    cerebras: cm.insteadOf('cerebras'),
    huggingface: cm.insteadOf('huggingface'),
    azure: cm.insteadOf('azure'),
    azureSkip: cm.insteadOf('azure', 'gpt-6.2-sol'),
    bedrock: cm.insteadOf('bedrock'),
    bedrockSkip: cm.insteadOf('bedrock', 'anthropic.claude-opus-5-5-v1:0'),
  }
  ok(dynMore.together === 'together:meta-llama/Llama-4-Maverick'
    && dynMore.togetherSkip === 'together:Qwen/Qwen3-235B'
    && dynMore.fireworks === 'fireworks:accounts/fireworks/models/deepseek-v4'
    && dynMore.cerebras === 'cerebras:llama-4-scout-17b'
    && dynMore.huggingface === 'huggingface:Qwen/Qwen3-Coder'
    && dynMore.azure === 'azure:gpt-6.2-sol'
    && dynMore.azureSkip === 'azure:gpt-6.1-terra'
    && dynMore.bedrock === 'bedrock:anthropic.claude-opus-5-5-v1:0'
    && dynMore.bedrockSkip === 'bedrock:amazon.nova-pro-v1:0',
  'insteadOf resolves dynamic MORE providers, Azure deployments, and cached Bedrock models', dynMore)

  ok(bedrockCalls === 1 && b1.length === 2 && b2.length === 2 && fs.existsSync(path.join(kitHome, 'cache', 'bedrock-models.json')),
    'cachedBedrock persists models to disk and serves cache within 6h TTL without re-fetching', { bedrockCalls, b1, b2 })

  // Aggregator full-list search beyond top 40.
  const tidyCount = lm.kept('openrouter')?.models?.length
  const fullCount = lm.allListed('openrouter')?.length
  const found = await cm.searchCached('rare-llama-70b', { allowSignIn: false })
  ok(tidyCount === 40 && fullCount === 55 && found.some((m) => m.id === 'openrouter:meta-llama/rare-llama-70b-instruct'),
    'aggregator providers keep display tidy (40) while full cached list (55) remains searchable', { tidyCount, fullCount, found })

  if (prevAz === undefined) delete process.env.AZURE_OPENAI_DEPLOYMENTS; else process.env.AZURE_OPENAI_DEPLOYMENTS = prevAz
  if (prevOr === undefined) delete process.env.OPENROUTER_API_KEY; else process.env.OPENROUTER_API_KEY = prevOr
}

// ---------- 7. CLI adapter flags & parsers ----------
{
  const gemAd = agents.adapter('gemini')
  const agyAd = agents.adapter('agy')
  const gemParsed = agents.parseGeminiModels('Available models:\n  auto (Auto)\n  gemini-4-neon (Gemini 4 Neon)\n  gemini-4-hydrogen (Gemini 4 Hydrogen)\n')
  const ocParsed = agents.parseCliModels('anthropic/claude-opus-5-5\nopenai/gpt-6.2-sol\n')
  ok(JSON.stringify(gemAd.model?.('gemini-4-neon')) === '["-m","gemini-4-neon"]'
    && gemParsed.models.join(',') === 'gemini-4-neon,gemini-4-hydrogen'
    && gemParsed.labels['gemini-4-neon'] === 'Gemini 4 Neon'
    && ocParsed.models.join(',') === 'anthropic/claude-opus-5-5,openai/gpt-6.2-sol',
  'Gemini CLI supports -m model flag & --list-models parser; OpenCode parser reads provider/model slugs', { gemParsed, ocParsed })
  ok(JSON.stringify(agyAd.resume?.('conv-1')) === '["--conversation","conv-1"]'
    && agyAd.status === 'osc7501'
    && agyAd.env?.AGY_CLI_OSC7501 === 'on'
    && agyAd.caps?.typeAhead === true,
  'Antigravity CLI preserves canonical --conversation, osc7501, and typeAhead capabilities', agyAd)
}

// ---------- 8. Daily catalog refresh + strict schema guard (local HTTP stand-in) ----------
{
  let mode = 'good'
  const srv = http.createServer((req, res) => {
    res.setHeader('content-type', 'application/json')
    if (mode === 'bad') { res.end(JSON.stringify({ asOf: 'broken', names: null })); return }
    res.end(JSON.stringify({
      ...bundled,
      names: { ...bundled.names, 'test-live-model-9': 'Test Live Model 9' },
    }))
  })
  await new Promise((r) => srv.listen(0, '127.0.0.1', r))
  const url = `http://127.0.0.1:${srv.address().port}/model-catalog.json`
  try {
    const r1 = await lm.refreshCatalog({ url, force: true })
    ok(r1.ok === true && lm.NAMES['test-live-model-9'] === 'Test Live Model 9'
      && fs.existsSync(path.join(kitHome, 'cache', 'model-catalog.json')),
    'refreshCatalog validates and applies refreshed catalog from remote URL and caches it on disk', r1)
    mode = 'bad'
    const r2 = await lm.refreshCatalog({ url, force: true })
    ok(r2.ok === false && lm.NAMES['test-live-model-9'] === 'Test Live Model 9',
      'refreshCatalog rejects invalid remote catalog schema without corrupting active metadata', r2)
  } finally {
    catalogMod.applyCatalog(bundled)
    await new Promise((r) => srv.close(r))
  }
}

// ---------- 8b. Retired Claude picks move by tier; a retired name covers only itself ----------
// Sonnet 4.5 (retired 30 November 2026) answers with the newest Sonnet (5.6, 21 Dec 2026), not with
// Opus 5.6, the provider's default at twice the price. gpt-4o-mini retiring (14 January 2027) retires
// its dated snapshots, not gpt-4o-mini-transcribe, a speech model of its own (the nightly's check
// and the server's match agree).
{
  const was = process.env.BRIDGE_TEST_RETIRED_ON
  process.env.BRIDGE_TEST_RETIRED_ON = '2026-12-19'
  const sonnet = cm.retiredInfo('anthropic:claude-sonnet-4-5-20250929')
  ok(sonnet?.instead === 'anthropic:claude-sonnet-5-6' && sonnet.successor === true && sonnet.insteadLabel === 'Sonnet 5.6', 'a retired Sonnet 4.5 pick answers with Sonnet 5.6, its successor', sonnet)
  const haiku = cm.retiredInfo('anthropic:claude-3-5-haiku-20241022')
  ok(haiku?.instead === 'anthropic:claude-haiku-5-5', 'a retired Haiku 3.5 pick answers with Haiku 5.5', haiku)
  ok(!cm.retiredInfo('anthropic:claude-opus-4-5'), 'Opus 4.5 is still served until its date (22 January 2027)')
  process.env.BRIDGE_TEST_RETIRED_ON = '2027-01-23'
  ok(cm.retiredInfo('anthropic:claude-opus-4-5-20251101')?.instead === 'anthropic:claude-opus-5-6', 'and after it, Opus 4.5 answers with Opus 5.6')
  process.env.BRIDGE_TEST_RETIRED_ON = was
  const late = syncMod.checkCatalog(bundled, new Date('2027-01-20T12:00:00Z'))
  ok(lm.retired('openai', 'gpt-4o-mini-2024-07-18', new Date('2027-01-20')) && !lm.retired('openai', 'gpt-4o-mini-transcribe', new Date('2027-01-20')) && late.length === 0, 'a retired name covers its dated snapshots, not another model whose name starts with it', late)
  const agy = (bundled.cliFallbacks.agy || []).map(([id]) => id)
  ok(['gemini-helium-high', 'gemini-4-neon-high', 'claude-opus-5-5-high'].every((x) => agy.includes(x)) && bundled.defaults.gemini.also.includes('gemini-helium'), 'Antigravity CLI and Gemini offer Gemini Helium, as their own lists do', agy)
}

// ---------- 9. CLI invocation of scripts/sync-models.mjs --check ----------
{
  let out = ''
  let code = 0
  try {
    out = execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'sync-models.mjs'), '--check'], { encoding: 'utf8' })
  } catch (e) {
    code = e.status || 1
    out = `${e.stdout || ''}${e.stderr || ''}`
  }
  ok(code === 0 && /Catalog OK/.test(out), 'node scripts/sync-models.mjs --check exits 0', { code, out: out.trim() })
}

process.exit(done().fail ? 1 : 0)
