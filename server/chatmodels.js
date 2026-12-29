// The models a chat (chatagent.js) can talk to, and how to talk to each. One list across every way
// you can reach a model:
//   your sign-in to an agent (Claude Code, Codex, Gemini CLI, ...), in its one-shot mode, so a
//     subscription works with nothing more to set up;
//   an API key saved in Settings › Model Providers (or in your environment), clouds included
//     (Azure OpenAI, AWS Bedrock, Google Vertex AI);
//   a model server on this computer (Ollama, LM Studio), or the local model built into Bridge AI
//     (llm.js), once you've downloaded it.
// A model is named "<route>:<model>": "cli:gemini", "openai:gpt-6.2-sol", "ollama:llama3.2". With a
// key saved, a provider's models are the ones its own list has now (livemodels.js), else a short list
// of its current ones; any model the provider has can be used by name, not only the ones listed. One
// it has retired answers with its current model instead, and says so (reply's retired).
//
// The conversation goes in as [{ role: 'user'|'assistant'|'tool', text, calls?, id?, name?, error? }]:
// an assistant turn may call tools (calls: [{ id, name, args }]) and each call's result comes back
// as a 'tool' turn. A user turn may carry pictures (images: ['data:image/png;base64,…']) for a model
// that can see them (canSee); other models get the words only. reply() turns that into each
// provider's own shape (OpenAI-style, Anthropic, Bedrock's Converse) and returns { text, calls }. A
// sign-in's one-shot mode has no tools. What each answer took (tokens in and out, as the provider
// says, and the seconds) is noted on this computer with the part of Bridge AI that asked
// (usagelog.js).
// Request shapes from each provider's docs: platform.claude.com (tool use), developers.openai.com
// (function calling), docs.cohere.com/docs/compatibility-api, docs.z.ai, huggingface.co/docs/
// inference-providers, learn.microsoft.com (Azure OpenAI v1), docs.aws.amazon.com/bedrock (Converse,
// API keys, SigV4), docs.cloud.google.com/vertex-ai (OpenAI-compatible endpoint, Claude rawPredict).
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { API, CLI, keyFor, oneShot, isJob, anthropicUrl } from './consult.js'
import { installed, adapter, loginPath } from './agents.js'
import { providerEnv, subscriptions, keysStamp } from './providers.js'
import { moreOn, hiddenModel, OFF } from './labs.js'
import { machine } from './machine.js'
import { chatModelName, cleanName, modelLabel } from '../src/models.js'
import { NOT_CHAT, SOURCES, listOf, listed, kept, allListed, cachedBedrock, keptBedrock, nameOf, retired, successorOf, learnGone, unknownModel } from './livemodels.js'
import * as llm from './llm.js'
import * as usagelog from './usagelog.js'
import * as counts from './counts.js'
import * as failures from './failures.js'
import { rawIn, plainError } from '../shared/failures.js'
import * as aiConsent from './aiconsent.js'
import { placeEn } from '../shared/places.js'
import { catalog } from '../shared/model-catalog.js'

const TIMEOUT = 5 * 60 * 1000
const until = (signal, ms = TIMEOUT) => (AbortSignal.any && signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : signal || AbortSignal.timeout(ms)) // any(): Node 20+
const env = () => ({ ...process.env, ...providerEnv() })
const trim = (u) => String(u || '').replace(/\/+$/, '')

// OpenAI-style routes beyond consult.js's (whose default model each has), from Settings › Model
// providers. Their models come from the provider's own list (livemodels.js SOURCES), else fallback
// (a short one), or only fixed where there's no list to ask.
const catDef = (id) => catalog().defaults?.[id] || {}
export const MORE = {
  moonshot: { label: 'Moonshot AI (Kimi)', base: () => 'https://api.moonshot.ai/v1', key: 'MOONSHOT_API_KEY', fallback: [...(catDef('moonshot').fallback || ['kimi-k3.1-pro', 'kimi-k3'])] },
  together: { label: 'Together AI', base: () => 'https://api.together.xyz/v1', key: 'TOGETHER_API_KEY' },
  fireworks: { label: 'Fireworks AI', base: () => 'https://api.fireworks.ai/inference/v1', key: 'FIREWORKS_API_KEY' },
  cerebras: { label: 'Cerebras', base: () => 'https://api.cerebras.ai/v1', key: 'CEREBRAS_API_KEY' },
  // Cohere's OpenAI-compatible API has no model list: its own API does.
  cohere: { label: 'Cohere', base: () => 'https://api.cohere.ai/compatibility/v1', key: 'COHERE_API_KEY', fallback: [...(catDef('cohere').fallback || ['command-a-plus-05-2026', 'command-a-03-2025'])] },
  // A Coding Plan key has its own base URL (Settings › Model Providers › Z.ai).
  zai: { label: 'Z.ai (GLM)', base: () => trim(env().ZAI_BASE_URL) || 'https://api.z.ai/api/paas/v4', key: 'ZAI_API_KEY', fixed: [...(catDef('zai').fixed || ['glm-5.4', 'glm-5.3', 'glm-5.3-flash', 'glm-4.7'])] },
  // Models any live provider serves; "org/model:provider" picks one.
  huggingface: { label: 'Hugging Face', base: () => 'https://router.huggingface.co/v1', key: 'HF_TOKEN' },
}
const LMSTUDIO = () => trim(env().LM_STUDIO_BASE_URL || 'http://127.0.0.1:1234/v1')
const OLLAMA = () => { const h = env().OLLAMA_HOST || 'http://127.0.0.1:11434'; return trim(/^https?:\/\//.test(h) ? h : `http://${h}`) }
const PROVIDER = { anthropic: 'Anthropic', openai: 'OpenAI', xai: 'xAI', meta: 'Meta', gemini: 'Google', perplexity: 'Perplexity', openrouter: 'OpenRouter', deepseek: 'DeepSeek', mistral: 'Mistral', groq: 'Groq', azure: 'Azure OpenAI', bedrock: 'AWS Bedrock', vertex: 'Google Vertex AI', ollama: 'Ollama, on this computer', lmstudio: 'LM Studio, on this computer', bridge: 'Open Models, on this computer' }
// What a CLI's one-shot answer comes from, said the way people know it.
const VIA = { claude: 'Claude', codex: 'ChatGPT', gemini: 'Gemini', agy: 'Antigravity', grok: 'Grok', 'grok-cli': 'Grok', cursor: 'Cursor', copilot: 'GitHub Copilot', opencode: 'OpenCode', qwen: 'Qwen' }

const getJSON = async (url, headers = {}, ms = 2500) => {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(ms) })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  return r.json()
}
const postJSON = async (url, body, ms = 2500) => {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  return r.json()
}
// Ollama's embedding models (nomic-embed-text, all-minilm, bge-m3) are BERT-family: they can't chat.
const ollamaChats = (m) => !NOT_CHAT.test(m.name) && !/bert$/i.test(m.details?.family || '')

// ---------- Clouds ----------
// Azure OpenAI: your deployments, named in Settings (a key alone can't list them).
const azure = () => {
  const e = env()
  return { key: e.AZURE_OPENAI_API_KEY, endpoint: trim(e.AZURE_OPENAI_ENDPOINT), version: e.OPENAI_API_VERSION || '', deployments: String(e.AZURE_OPENAI_DEPLOYMENTS || '').split(',').map((x) => x.trim()).filter(Boolean) }
}

// AWS: a Bedrock API key, else the access keys of your AWS profile (signed with SigV4).
const iniSections = (file) => {
  const out = {}
  let cur = null
  try {
    for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const l = raw.trim()
      if (!l || l.startsWith('#') || l.startsWith(';')) continue
      const h = /^\[(.+)\]$/.exec(l)
      if (h) { cur = out[h[1].trim()] = out[h[1].trim()] || {}; continue }
      const kv = /^([^=]+?)\s*=\s*(.*)$/.exec(l)
      if (kv && cur) cur[kv[1].trim()] = kv[2].trim()
    }
  } catch { /* no file */ }
  return out
}
function aws() {
  const e = env()
  const profile = e.AWS_PROFILE || 'default'
  const conf = iniSections(e.AWS_CONFIG_FILE || path.join(os.homedir(), '.aws', 'config'))[profile === 'default' ? 'default' : `profile ${profile}`] || {}
  const region0 = e.AWS_REGION || e.AWS_DEFAULT_REGION || conf.region || 'us-east-1'
  // (Only a region as AWS writes one: anything else would make the request's host another's.)
  const region = REGION.test(String(region0).trim()) ? String(region0).trim() : 'bad-region'
  if (e.AWS_BEARER_TOKEN_BEDROCK) return { region, bearer: e.AWS_BEARER_TOKEN_BEDROCK }
  if (e.AWS_ACCESS_KEY_ID && e.AWS_SECRET_ACCESS_KEY) return { region, creds: { id: e.AWS_ACCESS_KEY_ID, secret: e.AWS_SECRET_ACCESS_KEY, token: e.AWS_SESSION_TOKEN } }
  const c = { ...conf, ...(iniSections(e.AWS_SHARED_CREDENTIALS_FILE || path.join(os.homedir(), '.aws', 'credentials'))[profile] || {}) }
  if (c.aws_access_key_id && c.aws_secret_access_key) return { region, creds: { id: c.aws_access_key_id, secret: c.aws_secret_access_key, token: c.aws_session_token } }
  return { region, sso: !!(c.sso_session || c.sso_start_url), none: true }
}
const awsReady = () => { const e = env(); return !!(e.AWS_BEARER_TOKEN_BEDROCK || e.AWS_REGION || e.AWS_PROFILE) && !aws().none }
// SigV4 (docs.aws.amazon.com/IAM/latest/UserGuide/reference_sigv-create-signed-request.html):
// each path segment encoded twice for every service but S3.
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
function sigv4({ method, host, pathname, query = {}, body = '', region, creds, service = 'bedrock' }) {
  const amz = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '')
  const date = amz.slice(0, 8)
  const hash = (x) => crypto.createHash('sha256').update(x).digest('hex')
  const hmac = (k, x) => crypto.createHmac('sha256', k).update(x).digest()
  const headers = { 'content-type': 'application/json', host, 'x-amz-date': amz, ...(creds.token ? { 'x-amz-security-token': creds.token } : {}) }
  const names = Object.keys(headers).sort()
  const canonPath = pathname.split('/').map((seg) => enc(seg)).join('/')
  const canonQuery = Object.keys(query).sort().map((k) => `${enc(k)}=${enc(String(query[k]))}`).join('&')
  const creq = [method, canonPath, canonQuery, names.map((n) => `${n}:${String(headers[n]).trim()}\n`).join(''), names.join(';'), hash(body)].join('\n')
  const scope = `${date}/${region}/${service}/aws4_request`
  let k = hmac(`AWS4${creds.secret}`, date)
  for (const part of [region, service, 'aws4_request']) k = hmac(k, part)
  const sig = crypto.createHmac('sha256', k).update(['AWS4-HMAC-SHA256', amz, scope, hash(creq)].join('\n')).digest('hex')
  return { ...headers, authorization: `AWS4-HMAC-SHA256 Credential=${creds.id}/${scope}, SignedHeaders=${names.join(';')}, Signature=${sig}` }
}
// A Bedrock request, signed whichever way you set up. pathname has its segments encoded once.
async function bedrock(host, pathname, { method = 'GET', query = {}, body, signal, ms } = {}) {
  const a = aws()
  if (a.none) throw new Error(a.sso ? `Your AWS profile signs in with SSO, which Bridge AI can't use yet. Add a Bedrock API key in ${placeEn('providers')} instead.` : `No AWS access keys or Bedrock API key found. Add a Bedrock API key in ${placeEn('providers')}.`)
  if (!REGION.test(a.region)) throw new Error(`The AWS region set isn't one of AWS's (such as us-east-1): set it again in ${placeEn('providers')} or your AWS config.`)
  const h = `${host}.${a.region}.amazonaws.com`
  const text = body == null ? '' : JSON.stringify(body)
  const qs = Object.keys(query).length ? `?${new URLSearchParams(query)}` : ''
  const headers = a.bearer ? { 'content-type': 'application/json', authorization: `Bearer ${a.bearer}` } : sigv4({ method, host: h, pathname, query, body: text, region: a.region, creds: a.creds })
  delete headers.host
  const r = await fetch(`https://${h}${pathname}${qs}`, { method, headers, body: body == null ? undefined : text, signal: signal ? until(signal) : AbortSignal.timeout(ms || 4000) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw failed('AWS Bedrock', r.status, j)
  return j
}
async function fetchBedrockModels() {
  const [profiles, base] = await Promise.all([
    bedrock('bedrock', '/inference-profiles', { query: { maxResults: '1000', type: 'SYSTEM_DEFINED' } }).catch(() => ({})),
    bedrock('bedrock', '/foundation-models', { query: { byOutputModality: 'TEXT' } }).catch(() => ({})),
  ])
  const out = (profiles.inferenceProfileSummaries || []).filter((p) => p.status === 'ACTIVE' && !NOT_CHAT.test(p.inferenceProfileId)).map((p) => ({ id: p.inferenceProfileId, label: p.inferenceProfileName || p.inferenceProfileId }))
  for (const m of base.modelSummaries || []) {
    if (!(m.inferenceTypesSupported || []).includes('ON_DEMAND') || NOT_CHAT.test(m.modelId) || m.modelLifecycle?.status === 'LEGACY') continue
    out.push({ id: m.modelId, label: `${m.providerName ? `${m.providerName} ` : ''}${m.modelName || m.modelId}` })
  }
  return out.slice(0, 60)
}
async function bedrockModels() {
  const a = aws()
  if (a.none) return []
  const fp = crypto.createHash('sha256').update(`${a.region}\n${a.bearer || a.creds?.id || ''}`).digest('hex').slice(0, 16)
  return cachedBedrock(fp, fetchBedrockModels)
}

// Google Vertex AI: an access token from your service account file, your gcloud login's
// application-default credentials, or the gcloud CLI. Kept until a few minutes before it expires.
let gtoken = { value: null, until: 0, user: false }
const b64url = (b) => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')
const form = (o) => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o).toString(), signal: AbortSignal.timeout(10000) })
async function googleToken() {
  if (gtoken.value && Date.now() < gtoken.until) return gtoken
  const file = env().GOOGLE_APPLICATION_CREDENTIALS || path.join(os.homedir(), '.config', 'gcloud', 'application_default_credentials.json')
  let c = null
  try { c = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { /* none */ }
  let got = null
  if (c?.type === 'service_account' && c.private_key && c.client_email) {
    const now = Math.floor(Date.now() / 1000)
    const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: c.private_key_id }))
    const claims = b64url(JSON.stringify({ iss: c.client_email, scope: 'https://www.googleapis.com/auth/cloud-platform', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }))
    const sig = b64url(crypto.createSign('RSA-SHA256').update(`${head}.${claims}`).sign(c.private_key))
    const r = await fetch('https://oauth2.googleapis.com/token', form({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claims}.${sig}` }))
    const j = await r.json().catch(() => ({}))
    if (!r.ok || !j.access_token) throw new Error(`Google turned down the service account (${j.error_description || j.error || `HTTP ${r.status}`}). Check the file in ${placeEn('providers')} › Vertex AI.`)
    got = { value: j.access_token, until: Date.now() + ((j.expires_in || 3600) - 300) * 1000, user: false }
  } else if (c?.type === 'authorized_user' && c.refresh_token) {
    const r = await fetch('https://oauth2.googleapis.com/token', form({ grant_type: 'refresh_token', client_id: c.client_id, client_secret: c.client_secret, refresh_token: c.refresh_token }))
    const j = await r.json().catch(() => ({}))
    if (!r.ok || !j.access_token) throw new Error(`Google turned down your gcloud login (${j.error_description || j.error || `HTTP ${r.status}`}). Run "gcloud auth application-default login" again.`)
    got = { value: j.access_token, until: Date.now() + ((j.expires_in || 3600) - 300) * 1000, user: true, quota: c.quota_project_id }
  } else {
    const PATH = await loginPath()
    const run = (args) => new Promise((resolve, reject) => execFile('gcloud', args, { timeout: 15000, env: { ...process.env, PATH } }, (err, out) => (err ? reject(err) : resolve(String(out).trim()))))
    const value = await run(['auth', 'application-default', 'print-access-token']).catch(() => run(['auth', 'print-access-token'])).catch(() => null)
    if (!value) throw new Error(`No Google Cloud login found. Add a service account file in ${placeEn('providers')} › Vertex AI, or run "gcloud auth application-default login".`)
    got = { value, until: Date.now() + 45 * 60 * 1000, user: true }
  }
  gtoken = got
  return got
}
// A Vertex AI location and an AWS region only as Google and AWS write them (europe-west4, global;
// us-east-1, us-gov-west-1): a value from the keys file is never let make the request's host another's.
export const LOCATION = /^(?:global|[a-z]{2,12}-[a-z]{2,12}\d{1,2})$/
export const REGION = /^[a-z]{2}(?:-gov|-iso[a-z]?)?-[a-z]{2,10}-\d{1,2}$/
// (bad: why no address is made of them, said where a request would go; root is null then.)
const vertex = () => {
  const e = env()
  const loc = String(e.GOOGLE_CLOUD_LOCATION || 'global').trim()
  const project = String(e.GOOGLE_CLOUD_PROJECT || '')
  // (A project with nothing in it that would end the path, or start a query or another address.)
  const bad = !LOCATION.test(loc) ? `Vertex AI's location "${loc.slice(0, 40)}" isn't one of Google's (such as us-central1 or global): set it again in ${placeEn('providers')}.`
    : project && !/^[A-Za-z0-9._:-]{1,100}$/.test(project) ? `Vertex AI's project "${project.slice(0, 40)}" isn't a Google Cloud project ID: set it again in ${placeEn('providers')}.` : null
  return { project, loc, bad, root: bad ? null : `https://${loc === 'global' ? '' : `${loc}-`}aiplatform.googleapis.com/v1/projects/${project}/locations/${loc}` }
}
// No model list on Vertex's OpenAI-compatible endpoint (Model Garden's is every publisher's whole
// catalogue, not your project's): Google's and Anthropic's current ones on Vertex, as their model
// pages name them (docs.cloud.google.com/vertex-ai/generative-ai/docs/learn/model-versions,
// platform.claude.com/docs/en/about-claude/models/overview), the first the one a retired pick falls
// back on. Others by name.
export const VERTEX_MODELS = [...(catDef('vertex').models || [['google/gemini-4-hydrogen', 'Gemini 4 Hydrogen'], ['google/gemini-4-neon', 'Gemini 4 Neon'], ['google/gemini-4-carbon', 'Gemini 4 Carbon'], ['claude-opus-5-5', 'Claude Opus 5.5'], ['claude-sonnet-5-5', 'Claude Sonnet 5.5'], ['claude-haiku-5-5', 'Claude Haiku 5.5']])]
async function vertexHeaders() {
  const t = await googleToken()
  return { authorization: `Bearer ${t.value}`, ...(t.user ? { 'x-goog-user-project': t.quota || vertex().project } : {}) }
}

// ---------- The list ----------
let cache = { at: 0, list: null, keys: 0 }
// Where a provider's list is asked (livemodels.js): its own API's address, or another server's at
// OPENAI_BASE_URL (custom: its models whatever they're called).
const listBase = (route) => (route === 'openai' ? trim(env().OPENAI_BASE_URL || API.openai.base) : route === 'anthropic' ? anthropicUrl() : MORE[route] ? MORE[route].base() : API[route]?.base || '')
// A key's models, as the list shows them: its provider's own list, else its short one (consult.js
// API's model and also; MORE's fixed or fallback). The usual one first; the rest more: true, so
// what's picked for you (index.js ranked) still takes one from each provider before a second.
// Never one the provider has retired, and never none: a list whose models have all retired (as
// OpenAI's gpt-5 ones did on 11 December 2026, for a server that lists only those) gives the short
// list, whose models are current.
export function offered(route, live, { first = null, short = [] } = {}) {
  const fine = (l) => l.filter((m) => m.id && !NOT_CHAT.test(m.id) && !retired(route, m.id))
  const own = fine([first, ...short].filter(Boolean).map((id) => ({ id })))
  const l = live ? fine(live) : own
  return l.length ? l : own
}
async function keyModels(route, key, { label, first = null, short = [], keep = false }) {
  const live = SOURCES[route] ? await listOf(route, { key, base: listBase(route), custom: route === 'openai' && !!env().OPENAI_BASE_URL, first }).catch(() => null) : null
  let l = offered(route, live, { first, short })
  if (keep && first && !l.some((m) => m.id === first)) l = [{ id: first }, ...l]
  return l.map((m, i) => ({ id: `${route}:${m.id}`, label: m.label || nameOf(m.id) || m.id, provider: label, via: 'key', ...(i ? { more: true } : {}) }))
}
// Each by the one name it has everywhere (src/models.js): "Opus 5.6", "Llama 3.2 3B", never the id.
// called: a provider's model by it, from the name its list gives where it has one.
const called = (model) => { const n = nameOf(model); return n && n !== model ? cleanName(n) : modelLabel(model) }
export const nameOfId = (id) => called(String(id || '').split(':').slice(1).join(':') || String(id || ''))
const named = (m) => ({ ...m, label: chatModelName(m) || m.label })
// Every model you can talk to right now: [{ id, label, provider, via, more? }], subscriptions first.
// via: 'sign-in' (an agent's one-shot mode, no tools), 'key', 'cloud' or 'local'. unsure: a tool that
// doesn't say whether it's signed in (the pickers leave it out: src/models.js chatRows). more: a key's
// model after the provider's usual one.
// Kept a minute, or until a key is saved or removed (a provider's own list longer: livemodels.js).
// The more models (labs.js) only when they're on, wherever they're served.
export async function models({ fresh = false } = {}) {
  if (!fresh && cache.list && cache.keys === keysStamp() && cache.more === moreOn() && cache.llm === llm.listStamp() && Date.now() - cache.at < 60 * 1000) return cache.list
  const out = []
  const have = new Set((await installed().catch(() => [])).map((a) => a.kind))
  const signedIn = new Map((await subscriptions().catch(() => [])).map((s) => [s.kind, s.signedIn]))
  for (const kind of Object.keys(CLI)) {
    if (have.has(kind) && signedIn.get(kind) !== false) out.push({ id: `cli:${kind}`, label: VIA[kind] || adapter(kind).label, provider: `Your ${adapter(kind).label} sign-in`, via: 'sign-in', ...(signedIn.get(kind) === null ? { unsure: true } : {}) })
  }
  const e = env()
  const keyed = await Promise.all(Object.entries(API).filter(([, a]) => !a.local && keyFor(a)).map(([id, a]) => keyModels(id, keyFor(a), { label: PROVIDER[id] || a.label, first: a.model, short: a.also || [], keep: !!a.keep })))
  for (const l of keyed) out.push(...l)
  const az = azure()
  if (az.key && az.endpoint) for (const d of az.deployments) out.push({ id: `azure:${d}`, label: d, provider: PROVIDER.azure, via: 'cloud' })
  const v = vertex()
  if (v.project) for (const [id, label] of VERTEX_MODELS) out.push({ id: `vertex:${id}`, label, provider: PROVIDER.vertex, via: 'cloud' })
  const lists = await Promise.all([
    ...Object.entries(MORE).filter(([, m]) => e[m.key]).map(([id, m]) => (m.fixed ? m.fixed.map((x) => ({ id: `${id}:${x}`, label: nameOf(x) || x, provider: m.label, via: 'key' })) : keyModels(id, e[m.key], { label: m.label, first: m.fallback?.[0] || null, short: m.fallback?.slice(1) || [] }))),
    awsReady() ? bedrockModels().then((l) => l.map((m) => ({ id: `bedrock:${m.id}`, label: m.label, provider: PROVIDER.bedrock, via: 'cloud' }))).catch(() => []) : [],
    ollamaTags().then((l) => l.filter(ollamaChats).map((m) => ({ id: `ollama:${m.name}`, label: m.name, provider: PROVIDER.ollama, via: 'local' }))).catch(() => []),
    getJSON(`${LMSTUDIO()}/models`, {}, 1200).then((j) => (j.data || []).map((m) => m.id).filter((x) => x && !NOT_CHAT.test(x)).map((x) => ({ id: `lmstudio:${x}`, label: x, provider: PROVIDER.lmstudio, via: 'local' }))).catch(() => []),
  ])
  for (const l of lists) out.push(...l)
  // The local model built in, last: only once it's downloaded (nothing is tried before that). The one
  // in use first, then any other downloaded that runs here.
  for (const m of await llm.usable().catch(() => [])) out.push({ id: llm.idOf(m.id), label: m.label, provider: PROVIDER.bridge, via: 'local', builtin: true, ...(m.agents?.length ? { agents: m.agents } : {}), ...(await llm.hereFor(m.id).then((here) => (here ? { here } : {}), () => ({}))) })
  const list = out.filter((m) => !hiddenModel(m.id)).map(named)
  cache = { at: Date.now(), list, keys: keysStamp(), more: moreOn(), llm: llm.listStamp() }
  return list
}

// Search across both the default model list and the full cached lists of aggregator providers
// (openrouter, together, fireworks, huggingface) without hitting the network.
export async function searchCached(query, { allowSignIn = true, limit = 60 } = {}) {
  const q = String(query || '').trim().toLowerCase()
  const base = cache.list || []
  const list = allowSignIn ? base : base.filter((m) => m.via !== 'sign-in')
  if (!q) return list
  const seen = new Set()
  const matches = []
  const words = q.split(/\s+/)
  const hit = (m) => { const all = `${m.label || ''} ${m.id || ''} ${m.provider || ''}`.toLowerCase(); return words.every((w) => all.includes(w)) }
  for (const m of list) {
    if (hit(m) && !seen.has(m.id)) { seen.add(m.id); matches.push(m) }
  }
  const e = env()
  const aggRoutes = [
    ...(keyFor(API.openrouter) ? [['openrouter', PROVIDER.openrouter]] : []),
    ...['together', 'fireworks', 'huggingface'].filter((r) => e[MORE[r].key]).map((r) => [r, MORE[r].label]),
  ]
  for (const [route, label] of aggRoutes) {
    for (const m of allListed(route)) {
      const id = `${route}:${m.id}`
      if (seen.has(id) || hiddenModel(id) || retired(route, m.id)) continue
      const item = named({ id, label: m.label || nameOf(m.id) || m.id, provider: label, via: 'key', more: true })
      if (hit(item)) { seen.add(id); matches.push(item) }
      if (matches.length >= limit) break
    }
    if (matches.length >= limit) break
  }
  return matches.slice(0, limit)
}

// A route by the name people know it, and how it's reached: { label, via } ('key', 'cloud', 'local').
export const routeInfo = (route) => ({ label: (PROVIDER[route] || MORE[route]?.label || API[route]?.label || route).replace(/, on this computer$/, ''), via: /^(ollama|lmstudio|bridge)$/.test(route) ? 'local' : /^(azure|bedrock|vertex)$/.test(route) ? 'cloud' : 'key' })

// How a model id reads in the chat: "GPT-5, OpenAI key"-ish, from the list when it's there.
export function describe(id, list = cache.list || []) {
  const m = list.find((x) => x.id === id)
  if (m) return m.via === 'sign-in' ? `${m.label} (${m.provider.replace(/^Your /, 'your ')})` : `${m.label} (${m.builtin ? 'on this computer' : m.provider})`
  const [route, ...rest] = String(id).split(':')
  return rest.length ? `${rest.join(':')} (${PROVIDER[route] || MORE[route]?.label || route})` : String(id)
}
// Whether a model can be given tools (a sign-in's one-shot mode can't).
export const canUseTools = (id) => !String(id || '').startsWith('cli:')

export const SYSTEM = 'You are a helpful assistant in Bridge AI, talking with the user directly. Be clear and direct, and say so when you are not sure. Use Markdown when it helps.'

// A sign-in's one-shot mode takes one prompt: the conversation goes in as a transcript.
function asTranscript(messages) {
  let text = ''
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    const line = m.role === 'tool' ? `Tool result (${m.name}): ${m.text}\n\n` : `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.text || ''}\n\n`
    if (text.length + line.length > 60000 && text) break // the latest turns, within reason
    text = line + text
  }
  return `The conversation so far:\n\n${text}Reply to the user's last message as the assistant. Answer with the reply only.`
}

// A provider's own sentences, whole ones up to 200 characters, without what's only for its support
// desk (a request's id, its help center): "The server had an error while processing your request."
const sentences = (msg) => {
  let out = ''
  for (const s of msg.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+(?=[^a-z])/)) {
    if (/\brequest ID\b|help ?cent(er|re)|contact (us|support)|^\(?please include\b/i.test(s)) continue
    if (`${out} ${s}`.length > 200) return out || `${s.slice(0, 197).replace(/\s+\S*$/, '')}…`
    out = out ? `${out} ${s}` : s
  }
  return out
}

// Said wherever a model is used (a meeting's notes, AI Assist, Settings' Models for Each Task), so
// in words for all of them: the chat agent adds its own /model to switch (chatagent.js).
// What the provider said itself is the log's (detail: failures.js), and only words reach people: its
// own when they read as a sentence ("Your credit balance is too low…"), else what it means.
const failed = (who, status, body) => {
  const msg = String(body?.error?.message || body?.message || body?.Message || (typeof body?.error === 'string' ? body.error : '') || '').slice(0, 400)
  const more = { status, detail: `${who} (${status}): ${msg}` }
  const e = (text, failure) => Object.assign(new Error(text), more, { failure })
  const words = msg && !rawIn(msg) ? sentences(msg) : ''
  const theirs = words ? ` (${words})` : ''
  if (status === 401 || status === 403) return e(`${who} turned the key down${theirs}. Check it in ${placeEn('providers')}.`, 'fail.model.key')
  if (unknownModel({ status, message: msg })) return e(`${who} doesn't know that model${theirs}. Pick another model.`, 'fail.model.unknown')
  if (status === 429 || /quota|rate.?limit|usage limit|out of credits/i.test(msg)) return e(`${who} says you're over your limit for now${theirs}. Try again later, or pick another model.`, 'fail.model.limit')
  if (status >= 500) return e(`${who} had a problem of its own${words ? `: ${words}` : `${/overloaded/i.test(msg) ? ' (too busy)' : ''}. Try again in a minute, or pick another model.`}`, 'fail.model.other')
  return e(words ? `${who} couldn't answer: ${words}` : `${who} couldn't answer. Try again; if it keeps happening, report it.`, 'fail.model.other')
}
// What failed when an answer didn't come (failures.js): the cause it was given, a provider out of
// reach, too long, or why by its words (counts.failReason: the key, a limit, or else other). And a
// failed fetch or a timeout said in words, not as itself.
export function causeOf(e) {
  if (e?.failure) return e.failure
  const s = `${e?.message || ''} ${e?.cause?.code || ''}`
  if (e?.name === 'TimeoutError' || /aborted due to timeout|timed? ?out|ETIMEDOUT/i.test(s)) return 'fail.model.timeout'
  if (/fetch failed|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|socket hang up|other side closed/i.test(s)) return 'fail.model.network'
  return `fail.model.${counts.failReason(e)}`
}
function inWords(e, id) {
  if (!e || typeof e !== 'object' || !rawIn(e.message)) return e
  const who = PROVIDER[String(id || '').split(':')[0]] || 'The model'
  const c = causeOf(e)
  e.detail ||= e.message
  e.message = c === 'fail.model.timeout' ? `${who} took too long to answer. Try again, or pick another model.`
    : c === 'fail.model.network' ? `Can't reach ${who}. Check the internet connection and try again.`
      : plainError(e.message)
  return e
}
const parseArgs = (s) => { if (s && typeof s === 'object') return s; try { return JSON.parse(s || '{}') } catch { return { _unparsed: String(s || '') } } }

// ---------- Pictures ----------
const pictures = (m) => (m.role === 'user' && Array.isArray(m.images) ? m.images.filter((u) => /^data:image\/(png|jpeg|webp);base64,/.test(u)) : [])
// Whether a model can look at a picture. A model on this computer says so itself (Ollama's
// capabilities, LM Studio's), asked once; one in a provider's list that says so (Anthropic's, xAI's)
// as it says; others are known by name. A sign-in's one-shot mode takes words only, and so does the
// local model built in (it runs without Gemma's picture part).
// By name, from each provider's models page (November 2026): every Claude and Gemini; OpenAI's
// GPT-4o, GPT-4.1, GPT-5 and GPT-6 families (not gpt-oss) and o3/o4; xAI's Grok 4 and later
// (grok-4.7: "text, image"); Mistral's Small, Medium and Large 3 and 4 (and their -latest), Ministral
// 3 and Pixtral; Meta's Llama 4 and Muse models; DeepSeek's Flash; Kimi K3; Cohere's Command A Plus
// and Vision; GLM-5.3 Flash; and the open vision models.
const SEES = /claude|gpt-4o|gpt-4\.1|gpt-([5-9]|\d{2})(\.\d+)?(-|$)|\bo[34]\b|o[34]-|gemini|grok-(2-vision|[4-9])|pixtral|llava|vision|[-_.]vl\b|vl[-:]|qwen[\d.]*-?vl|gemma-?3|minicpm-v|moondream|llama-?4|muse-(spark|wonder|ember)|mistral-(small|medium|large)-(3|4|latest)|ministral-\d+b-2512|deepseek-(v4\.1-)?flash|kimi-k3|command-a-(plus|vision)|glm-5\.[4-9]|glm-5(\.\d)?-flash|nova-(pro|lite|premier)|glm-4\.\dv/i
const seeing = new Map()
export async function canSee(id) {
  const [route, ...rest] = String(id || '').split(':')
  const model = rest.join(':')
  if (!model || route === 'cli' || route === 'bridge') return false
  if (seeing.has(id)) return seeing.get(id)
  const said = listed(route, model)?.sees
  let yes = typeof said === 'boolean' ? said : SEES.test(model)
  if (route === 'ollama' || route === 'lmstudio') yes = await localInfo(id).then((i) => i?.vision ?? yes).catch(() => yes)
  seeing.set(id, yes)
  return yes
}

// ---------- Each provider's shape ----------
function openaiMessages(messages, system) {
  const out = [{ role: 'system', content: system }]
  for (const m of messages) {
    if (m.role === 'tool') out.push({ role: 'tool', tool_call_id: m.id, content: m.text || '' })
    else if (pictures(m).length) out.push({ role: 'user', content: [{ type: 'text', text: m.text || '' }, ...pictures(m).map((url) => ({ type: 'image_url', image_url: { url } }))] })
    else if (m.role === 'assistant' && m.calls?.length) out.push({ role: 'assistant', content: m.text || null, tool_calls: m.calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args || {}) } })) })
    else out.push({ role: m.role, content: m.text || '' })
  }
  return out
}
// A thinking model's reasoning, when it comes back in the answer itself: <think>…</think> blocks, as
// Qwen and DeepSeek's open models write them; reasoning that ends in </think> with no <think> before
// it (the chat template put that in the prompt); or a <think> never closed (all of it was reasoning).
export const unthink = (s) => String(s || '')
  .replace(/^(?:(?!<(?:think|thinking)>)[\s\S])*?<\/(think|thinking)>/i, '')
  .replace(/<(think|thinking)>[\s\S]*?(<\/\1>|$)/gi, '')
  .trim()

// json: a JSON schema the answer is held to (response_format), for providers that take one. One that
// turns it down gets the question again without it, as plain text.
// extra: more of the request, for one server's own fields (llama-server's chat_template_kwargs).
// onStats: told how fast it read and wrote, when the server says (llama-server's timings).
// stream (with onPartial): the answer as it's written, each tool call's arguments so far handed on as
// they grow (Computer Use runs each line as it comes); the same answer at the end.
async function openaiStyle(who, url, headers, model, messages, { signal, tools, system, json, strict = false, ms, extra, onStats, stream = false, onPartial = null, fetch = globalThis.fetch }) {
  const body = { model, messages: openaiMessages(messages, system), ...extra }
  if (tools?.length) body.tools = tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }))
  if (json) body.response_format = { type: 'json_schema', json_schema: { name: 'answer', ...(strict ? { strict: true } : {}), schema: json } }
  if (stream && !json) Object.assign(body, { stream: true, stream_options: { include_usage: true } })
  const r = await fetch(url, { method: 'POST', signal: until(signal, ms), headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
  const j = body.stream && r.ok ? await openaiStream(r, onPartial) : await r.json().catch(() => ({}))
  if (!r.ok && json && (r.status === 400 || r.status === 422) && !tooLongSaid(j)) return openaiStyle(who, url, headers, model, messages, { signal, tools, system, ms, extra, onStats, fetch })
  if (!r.ok) throw Object.assign(failed(who, r.status, j), { body: j })
  if (j.timings && onStats) onStats(j.timings)
  const msg = j.choices?.[0]?.message || {}
  let text = unthink(msg.content)
  if (Array.isArray(j.citations) && j.citations.length) text += `\n\nSources:\n${j.citations.map((u, i) => `[${i + 1}] ${u}`).join('\n')}`
  const calls = (msg.tool_calls || []).filter((c) => c.function?.name).map((c, i) => ({ id: c.id || `call_${Date.now().toString(36)}_${i}`, name: c.function.name, args: parseArgs(c.function.arguments) }))
  if (!text && !calls.length) throw new Error(msg.content || msg.reasoning_content || msg.reasoning ? `${who} only thought, and sent back no answer` : `${who} sent back an empty answer`)
  return { text, calls, usage: usagelog.usageOf(j) }
}
const bearer = (k) => (k ? { authorization: `Bearer ${k}` } : {})
// A streamed answer's server-sent events, each event's data as JSON.
async function* sse(r) {
  const dec = new TextDecoder()
  let buf = ''
  for await (const chunk of r.body) {
    buf = `${buf}${dec.decode(chunk, { stream: true })}`.replace(/\r\n/g, '\n')
    for (let i = buf.indexOf('\n\n'); i >= 0; i = buf.indexOf('\n\n')) {
      const data = buf.slice(0, i).split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n')
      buf = buf.slice(i + 2)
      if (!data || data === '[DONE]') continue
      try { yield JSON.parse(data) } catch { /* not an event of ours */ }
    }
  }
}
// OpenAI's chat completions, streamed (platform.openai.com: streaming, function calling): the deltas
// put back together as the answer it would have sent whole, usage from its last chunk.
async function openaiStream(r, onPartial) {
  let text = ''
  let usage = null
  let model = null
  const calls = []
  for await (const ev of sse(r)) {
    if (ev.error) throw new Error(ev.error.message || 'The stream failed')
    model ||= ev.model || null
    if (ev.usage) usage = ev.usage
    const d = ev.choices?.[0]?.delta
    if (!d) continue
    if (typeof d.content === 'string') text += d.content
    for (const t of d.tool_calls || []) {
      const c = (calls[t.index ?? 0] ||= { id: '', name: '', args: '' })
      if (t.id) c.id = t.id
      if (t.function?.name) c.name += t.function.name
      if (t.function?.arguments) { c.args += t.function.arguments; try { onPartial?.({ name: c.name, argsText: c.args, index: t.index ?? 0 }) } catch { /* its own */ } }
    }
  }
  return { model, usage, choices: [{ message: { content: text, tool_calls: calls.filter(Boolean).map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.args } })) } }] }
}
// (For the tests: each stream read from a made-up answer.)
export const streamsForTests = { openai: (r, f) => openaiStream(r, f), anthropic: (r, f) => anthropicStream(r, f) }
// Anthropic's Messages API, streamed (platform.claude.com: streaming messages): its content blocks
// put back together, a tool's input from its JSON deltas, usage from message_start and message_delta.
async function anthropicStream(r, onPartial) {
  const blocks = []
  let usage = {}
  let model = null
  for await (const ev of sse(r)) {
    if (ev.type === 'error') throw new Error(ev.error?.message || 'The stream failed')
    if (ev.type === 'message_start') { usage = { ...(ev.message?.usage || {}) }; model = ev.message?.model || null } else if (ev.type === 'content_block_start') blocks[ev.index] = { ...ev.content_block, json: '', text: ev.content_block?.text || '' }
    else if (ev.type === 'content_block_delta') {
      const b = blocks[ev.index]
      if (!b) continue
      if (ev.delta?.type === 'input_json_delta') { b.json += ev.delta.partial_json || ''; try { onPartial?.({ name: b.name, argsText: b.json, index: ev.index }) } catch { /* its own */ } } else if (ev.delta?.type === 'text_delta') b.text += ev.delta.text || ''
    } else if (ev.type === 'message_delta' && ev.usage) usage = { ...usage, ...ev.usage }
  }
  return { model, usage, content: blocks.filter(Boolean).map((b) => (b.type === 'tool_use' ? { type: 'tool_use', id: b.id, name: b.name, input: parseArgs(b.json || '{}') } : { type: b.type, text: b.text })) }
}

// Anthropic's Messages API (also Claude on Vertex): one role at a time, tool results first.
function anthropicMessages(messages) {
  const out = []
  const add = (role, block) => { const last = out.at(-1); if (last?.role === role) last.content.push(block); else out.push({ role, content: [block] }) }
  for (const m of messages) {
    if (m.role === 'tool') add('user', { type: 'tool_result', tool_use_id: m.id, content: m.text || '', ...(m.error && { is_error: true }) })
    else if (m.role === 'assistant') {
      if (m.text) add('assistant', { type: 'text', text: m.text })
      for (const c of m.calls || []) add('assistant', { type: 'tool_use', id: c.id, name: c.name, input: c.args || {} })
    } else {
      for (const url of pictures(m)) add('user', { type: 'image', source: { type: 'base64', media_type: url.slice(5, url.indexOf(';')), data: url.slice(url.indexOf(',') + 1) } })
      if (m.text) add('user', { type: 'text', text: m.text })
    }
  }
  for (const m of out) if (m.role === 'user') m.content.sort((a, b) => (a.type === 'tool_result' ? 0 : 1) - (b.type === 'tool_result' ? 0 : 1))
  return out
}
// cache: the tools and the system prompt are the same on every call of a job (Computer Use's turns),
// so they're marked for Anthropic's prompt cache (cache_control on the system prompt's block, which
// covers the tools before it: platform.claude.com, prompt caching). Read back at a tenth of the price.
// With tools and no cache asked for (a chat's or a bot's steps, each sending all before it again), the
// end of what's sent is marked too, so each step reads the last one's back. (Not Computer Use's, whose
// earlier screenshots are taken out as it goes.)
async function anthropicStyle(who, url, headers, body0, messages, { signal, tools, system, cache = false, stream = false, onPartial = null }) {
  const body = { ...body0, max_tokens: 8192, system: cache && system ? [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }] : system, messages: anthropicMessages(messages), ...(stream ? { stream: true } : {}) }
  if (tools?.length && !cache) {
    const end = body.messages.at(-1)?.content.at(-1)
    if (end && (end.type !== 'text' || end.text)) end.cache_control = { type: 'ephemeral' }
  }
  if (tools?.length) body.tools = tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters }))
  const r = await fetch(url, { method: 'POST', signal: until(signal), headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
  const j = stream && r.ok ? await anthropicStream(r, onPartial) : await r.json().catch(() => ({}))
  if (!r.ok) throw failed(who, r.status, j)
  const text = (j.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim()
  const calls = (j.content || []).filter((c) => c.type === 'tool_use').map((c) => ({ id: c.id, name: c.name, args: c.input || {} }))
  if (!text && !calls.length) throw new Error(`${who} sent back an empty answer`)
  return { text, calls, usage: usagelog.usageOf(j) }
}

// Bedrock's Converse API: content blocks keyed by kind ({ text }, { toolUse }, { toolResult }).
function converseMessages(messages) {
  const out = []
  const add = (role, block) => { const last = out.at(-1); if (last?.role === role) last.content.push(block); else out.push({ role, content: [block] }) }
  for (const m of messages) {
    if (m.role === 'tool') add('user', { toolResult: { toolUseId: m.id, content: [{ text: m.text || '(no output)' }], status: m.error ? 'error' : 'success' } })
    else if (m.role === 'assistant') {
      if (m.text) add('assistant', { text: m.text })
      for (const c of m.calls || []) add('assistant', { toolUse: { toolUseId: c.id, name: c.name, input: c.args || {} } })
    } else {
      for (const url of pictures(m)) add('user', { image: { format: url.slice(11, url.indexOf(';')), source: { bytes: url.slice(url.indexOf(',') + 1) } } })
      if (m.text) add('user', { text: m.text })
    }
  }
  for (const m of out) if (m.role === 'user') m.content.sort((a, b) => (a.toolResult ? 0 : 1) - (b.toolResult ? 0 : 1))
  return out
}
async function converse(model, messages, { signal, tools, system }) {
  const body = { messages: converseMessages(messages), system: [{ text: system }], inferenceConfig: { maxTokens: 8192 } }
  if (tools?.length) body.toolConfig = { tools: tools.map((t) => ({ toolSpec: { name: t.name, description: t.description, inputSchema: { json: t.parameters } } })) }
  const j = await bedrock('bedrock-runtime', `/model/${enc(model)}/converse`, { method: 'POST', body, signal })
  const content = j.output?.message?.content || []
  const text = content.filter((c) => typeof c.text === 'string').map((c) => c.text).join('\n').trim()
  const calls = content.filter((c) => c.toolUse).map((c) => ({ id: c.toolUse.toolUseId, name: c.toolUse.name, args: c.toolUse.input || {} }))
  if (!text && !calls.length) throw new Error(`AWS Bedrock sent back an empty answer${j.stopReason ? ` (${j.stopReason})` : ''}`)
  return { text, calls, usage: usagelog.usageOf(j) }
}

// ---------- Models on this computer ----------
// Ollama and LM Studio run a model with a context (how much it reads at a time) that is often far
// smaller than what the model takes: Ollama's is 4,096 tokens on most computers, and its
// OpenAI-style API can't be asked for more. A prompt longer than that loses its start without a
// word (Ollama keeps the first four tokens and the last half of the context, and answers as if
// that was all). So Bridge AI reads what each model takes (Ollama's /api/show, LM Studio's model
// list), talks to Ollama through its own API with a context that fits each request
// (options.num_ctx, in a few steps, as each new size reloads the model), tells Ollama to refuse
// rather than cut a one-off job's prompt, and says so when a job can't fit. Models that think
// before they answer (Qwen3.5 and others) are asked not to for Bridge AI's own jobs, which would
// otherwise wait on minutes of reasoning nobody reads; a chat leaves that to the model.
export const isLocal = (id) => /^(ollama|lmstudio|bridge):/.test(String(id || ''))
// Ollama's own list, and which of those it only passes on: a cloud model of its own, or one another
// computer runs, says so there (remote_host) whatever it's called here.
const passedOn = new Map() // its name here -> the host that runs it
async function ollamaTags(ms = 1200) {
  const l = (await getJSON(`${OLLAMA()}/api/tags`, {}, ms)).models || []
  passedOn.clear()
  for (const m of l) if (m.remote_host || m.remote_model) passedOn.set(m.name, nameOfHost(String(m.remote_host || 'https://ollama.com')) || String(m.remote_host).slice(0, 80))
  return l
}
const nameOfHost = (u) => { try { return new URL(/^[a-z]+:\/\//i.test(u) ? u : `http://${u}`).hostname.replace(/^\[|\]$/g, '').toLowerCase() } catch { return '' } }
const HERE = /^(localhost|127(\.\d+){3}|0\.0\.0\.0|::1|::)$/i
const OLLAMAS = 'Ollama\'s servers'
// Where one of those runs, when that isn't this computer: an Ollama or LM Studio at another address, or
// one of Ollama's cloud models, which it lists beside your own. null: here.
export function runsAt(id) {
  const [, app, name = ''] = /^(ollama|lmstudio):(.*)$/.exec(String(id || '')) || []
  if (!app) return null
  const on = app === 'ollama' ? passedOn.get(name) : null
  if (on && !HERE.test(on)) return /(?:^|\.)ollama\.com$/.test(on) ? OLLAMAS : on
  if (app === 'ollama' && /[:-]cloud$/i.test(name)) return OLLAMAS
  const host = nameOfHost(app === 'ollama' ? OLLAMA() : LMSTUDIO())
  return !host || HERE.test(host) ? null : host
}
// The same, looked at now, for one whose place was agreed to (Insights' report): { at: runsAt's, or the
// address set in its provider's place, or null; key: what's compared with last time's }. null: an Ollama
// that isn't there, or no longer has it.
export async function placeOf(id) {
  if (/^ollama:/.test(id)) { const l = await ollamaTags(5000).catch(() => null); if (!l?.some((m) => `ollama:${m.name}` === id)) return null }
  const at = isLocal(id) ? runsAt(id) : endpointOf(id)?.host || null
  return { at, key: !at ? (isLocal(id) ? 'here' : 'own') : at === OLLAMAS ? 'ollama.com' : endpointOf(id)?.host || at }
}
// Where a model's requests go when its address is one set in Settings or the keys file (OpenAI's,
// Z.ai's, LM Studio's or Ollama's base URL, Azure's endpoint) rather than its provider's own: { route,
// base, host } (Computer Use sends the screen only to one the person allowed at the computer:
// server/applimits.js endpointOk), or null for a provider's own address, a sign-in's, or Bridge AI's.
const hostOf = (u) => { try { return new URL(u).host.toLowerCase() } catch { return '' } }
export function endpointOf(id) {
  const route = String(id || '').split(':')[0]
  const e = env()
  const set = (v, def) => {
    const base = trim(v || '')
    return base && hostOf(base) !== hostOf(def) ? { route, base, host: hostOf(base) || base.slice(0, 80) } : null
  }
  if (route === 'openai') return set(e.OPENAI_BASE_URL, API.openai.base)
  if (route === 'zai') return set(e.ZAI_BASE_URL, 'https://api.z.ai/api/paas/v4')
  if (route === 'lmstudio') return set(e.LM_STUDIO_BASE_URL, 'http://127.0.0.1:1234/v1')
  if (route === 'ollama') { const h = e.OLLAMA_HOST ? (/^https?:\/\//.test(e.OLLAMA_HOST) ? e.OLLAMA_HOST : `http://${e.OLLAMA_HOST}`) : ''; return set(h, 'http://127.0.0.1:11434') }
  if (route === 'azure') { const base = azure().endpoint; return base && !/\.(?:openai\.azure\.com|cognitiveservices\.azure\.com)$/i.test(hostOf(base)) ? { route, base, host: hostOf(base) || base.slice(0, 80) } : null }
  // (Vertex AI's and Bedrock's hosts are made from a location and a region: one that isn't Google's
  // or AWS's own form is said as where it would go, so it's asked about, though the request refuses it too.)
  if (route === 'vertex') { const loc = String(e.GOOGLE_CLOUD_LOCATION || 'global').trim(); return LOCATION.test(loc) ? null : { route, base: `location:${loc.slice(0, 120)}`, host: loc.slice(0, 80) } }
  if (route === 'bedrock') { const r = String(e.AWS_REGION || e.AWS_DEFAULT_REGION || '').trim(); return !r || REGION.test(r) ? null : { route, base: `region:${r.slice(0, 120)}`, host: r.slice(0, 80) } }
  return null
}
const LMS_ROOT = () => LMSTUDIO().replace(/\/v1$/, '')
// LM Studio picks a model's context when it loads it (4,096 tokens unless you set more for that
// model), and its API can't change it per request: until it's loaded, Bridge AI plans for that.
const LMS_UNLOADED = 4096
// The room left for the answer.
export const ANSWER = 2048
// About 3.2 characters a token in English with timestamps (a little under what tokenizers give, so
// a piece never comes out too big), and about one a character in Chinese, Japanese and Korean.
export function tokensOf(s) {
  const t = String(s || '')
  const wide = (t.match(/[　-鿿가-힯豈-﫿＀-￯]/g) || []).length
  return Math.ceil((t.length - wide) / 3.2 + wide * 1.2)
}
// The most context to ask Ollama for, from this computer's memory: a long one takes memory of its
// own on top of the model's (a 32K context, about 2 to 4 GB for a 4 to 8B model).
const ceiling = (memGB) => (memGB >= 48 ? 65536 : memGB >= 24 ? 32768 : memGB >= 12 ? 16384 : 8192)
const STEPS = [8192, 16384, 32768, 65536, 131072, 262144]
const billions = (s) => { const m = /([\d.]+)\s*([BM])\b/i.exec(String(s || '')); return m ? Number(m[1]) / (m[2].toUpperCase() === 'M' ? 1000 : 1) : null }

async function ollamaInfo(model) {
  const [show, ps] = await Promise.all([postJSON(`${OLLAMA()}/api/show`, { model }), getJSON(`${OLLAMA()}/api/ps`, {}, 1500).catch(() => ({}))])
  const mi = show.model_info || {}
  const max = Number(mi[`${mi['general.architecture']}.context_length`] ?? Object.entries(mi).find(([k]) => /\.context_length$/.test(k))?.[1]) || null
  const run = (ps.models || []).find((m) => m.name === model || m.model === model)
  const caps = show.capabilities || []
  return { max, loaded: Number(run?.context_length) || null, thinks: caps.includes('thinking'), vision: caps.includes('vision'), billions: billions(show.details?.parameter_size), gpu: run && run.size_vram != null ? Number(run.size_vram) > 0 : null }
}
async function lmsInfo(model) {
  const j = await getJSON(`${LMS_ROOT()}/api/v1/models`, {}, 2000).catch(() => null)
  const m = (j?.models || []).find((x) => x.key === model || (x.loaded_instances || []).some((i) => i.id === model))
  if (m) {
    const inst = (m.loaded_instances || []).find((i) => i.id === model) || m.loaded_instances?.[0]
    const r = m.capabilities?.reasoning
    return { max: Number(m.max_context_length) || null, loaded: Number(inst?.config?.context_length) || null, thinks: !!r, canStop: (r?.allowed_options || []).includes('off'), vision: !!m.capabilities?.vision, billions: billions(m.params_string), gpu: null }
  }
  // An older LM Studio: only its first REST API, which may not say the context it loaded.
  const v0 = await getJSON(`${LMS_ROOT()}/api/v0/models/${encodeURIComponent(model)}`, {}, 2000)
  return { max: Number(v0.max_context_length) || null, loaded: Number(v0.loaded_context_length) || null, thinks: false, vision: v0.type === 'vlm', billions: null, gpu: null }
}
const infos = new Map() // id -> { at, value }
// What a model on this computer takes: { max, loaded, thinks, canStop, vision, billions, gpu }, or
// null when its server doesn't say. Kept two minutes.
export async function localInfo(id, { fresh = false } = {}) {
  if (!isLocal(id)) return null
  const was = infos.get(id)
  if (!fresh && was && Date.now() - was.at < 2 * 60 * 1000) return was.value
  const [route, ...rest] = String(id).split(':')
  if (route === 'bridge') return bridgeInfo(id)
  const value = await (route === 'ollama' ? ollamaInfo : lmsInfo)(rest.join(':')).catch(() => null)
  infos.set(id, { at: Date.now(), value })
  return value
}
// The local model built in: what it reads at a time on this computer, whether it's loaded now, and
// whether it has a GPU here (Metal on Apple Silicon, Vulkan where llama.cpp found one). Its speed is
// guessed from the parameters at work for each word (2.3 billion for Gemma 4 E2B) until it's been used.
async function bridgeInfo(id) {
  const f = await llm.fit()
  const m = f.machine
  const mod = llm.findModel(id) || llm.MODELS[0]
  const gpu = f.gpu ? llm.gpuPath(m, f.gpu) : m.platform === 'darwin' ? m.arch === 'arm64' : m.docker ? false : null
  return { max: mod.context, loaded: llm.loaded() ? await llm.context(id) : null, thinks: false, canStop: true, vision: false, billions: mod.active, gpu }
}
// How many tokens one request to a model on this computer can hold (null for any other model):
// Ollama's, as much as the model takes up to what this computer's memory holds (or more, when it's
// already running with more); LM Studio's, the context it loaded the model with.
export async function contextOf(id) {
  if (!isLocal(id)) return null
  const i = await localInfo(id)
  if (String(id).startsWith('lmstudio:')) return i?.loaded || Math.min(i?.max || LMS_UNLOADED, LMS_UNLOADED)
  if (String(id).startsWith('bridge:')) return llm.context(id)
  return Math.max(Math.min(i?.max || 8192, ceiling((await machine()).memGB)), i?.loaded || 0)
}
// The context to ask Ollama for: the one it's running with when that's enough (a new size reloads
// the model), else the next step up, within the most it takes.
const ctxFor = (need, i, cap) => (i?.loaded && i.loaded >= need ? i.loaded : Math.min(cap, STEPS.find((s) => s >= need) || cap))
const fmtK = (n) => (n >= 1024 ? `${Math.round(n / 1024)}K` : String(n))
function tooLong(id, ctx, need) {
  const route = String(id).split(':')[0]
  const how = route === 'lmstudio' ? 'Load it with a longer context in LM Studio (the model\'s Context Length), or pick another model.' : 'Pick a model with a longer context, or one on a computer with more memory.'
  const name = route === 'bridge' ? llm.labelOf(id) || 'The local model' : nameOfId(id)
  return Object.assign(new Error(`${name} takes ${fmtK(ctx)} tokens at a time, and this needs about ${fmtK(need)}. ${how}`), { code: 'too_long', context: ctx, need })
}
const tooLongSaid = (j) => /context (length|size|window)|exceeds the available context|longer than the context|too many tokens|n_ctx/i.test(JSON.stringify(j?.error || j?.message || ''))

// How fast a model on this computer is here: measured once it's been used (Ollama and LM Studio say
// how fast they read and wrote), else a guess for this kind of computer, for a 4B model: Apple
// Silicon's GPU, or a processor alone (an Intel Mac; Ollama runs on its processor only). Elsewhere,
// whether there's a GPU it can use shows once a model is running.
const speeds = new Map() // id -> { read, write } tokens a second
function measured(id, read, write) {
  // (The built-in one's are kept, for Open Models and the next time: llm.js.)
  if (llm.isOurs(id)) llm.noteSpeed(id, { read, write }).catch(() => {})
  const was = speeds.get(id)
  const mix = (a, b) => (a && b ? Math.round((a + b) / 2) : Math.round(a || b || 0) || null)
  speeds.set(id, { read: mix(was?.read, read), write: mix(was?.write, write) })
}
async function pace(id) {
  const m = await machine()
  const i = await localInfo(id)
  const appleGpu = m.platform === 'darwin' && (m.arch === 'arm64' || m.rosetta)
  const gpu = i?.gpu ?? (m.platform === 'darwin' ? appleGpu : m.docker ? false : null)
  const s = speeds.get(id) || (llm.isOurs(id) ? llm.speedOf(id) : null)
  if (s?.read && s?.write) return { read: s.read, write: s.write, measured: true, gpu }
  const scale = Math.max(1, (i?.billions || 4) / 4)
  const guess = gpu ? { read: 300, write: 25 } : { read: 40, write: 8 }
  return { read: Math.round(guess.read / scale), write: Math.round(guess.write / scale), measured: false, gpu, sure: gpu != null }
}
// How long a request of text (or that many tokens) and an answer of about out tokens takes on this
// model here, in seconds: { seconds, measured, gpu, sure, billions }. sure: false when it's a guess.
export async function estimate(id, text, out = 800) {
  if (!isLocal(id)) return null
  const p = await pace(id)
  const i = await localInfo(id)
  return { seconds: Math.round(3 + (typeof text === 'number' ? text : tokensOf(text)) / p.read + out / p.write), measured: p.measured, gpu: p.gpu, sure: p.measured || p.sure, billions: i?.billions || null }
}
// How fast a model here reads and writes, tokens a second: { read, write, measured, gpu }.
export const speed = (id) => (isLocal(id) ? pace(id) : Promise.resolve(null))
// Long enough for this computer: a processor alone can take many minutes over a long prompt, so the
// usual five minutes would end work that was going fine. Up to 45.
async function callTime(id, text, out) {
  const e = await estimate(id, text, out)
  return Math.min(45 * 60, Math.max(TIMEOUT / 1000, e.seconds * 3 + 60)) * 1000
}
const allText = (messages, system, tools) => `${system || ''}\n${messages.map((m) => `${m.text || ''}${m.calls ? JSON.stringify(m.calls) : ''}`).join('\n')}${tools?.length ? JSON.stringify(tools) : ''}`

// Ollama's own chat API: the context set, thinking off, the schema as `format`, pictures as `images`.
function ollamaMessages(messages, system) {
  const out = [{ role: 'system', content: system }]
  for (const m of messages) {
    if (m.role === 'tool') out.push({ role: 'tool', content: m.text || '', tool_name: m.name })
    else if (m.role === 'assistant' && m.calls?.length) out.push({ role: 'assistant', content: m.text || '', tool_calls: m.calls.map((c) => ({ function: { name: c.name, arguments: c.args || {} } })) })
    else out.push({ role: m.role, content: m.text || '', ...(pictures(m).length ? { images: pictures(m).map((u) => u.slice(u.indexOf(',') + 1)) } : {}) })
  }
  return out
}
async function ollamaChat(model, messages, o) {
  const id = `ollama:${model}`
  const [i, cap] = [await localInfo(id), await contextOf(id)]
  const text = allText(messages, o.system, o.tools)
  const need = tokensOf(text) + ANSWER
  // One message is one of Bridge AI's jobs (notes, a question): all of it or nothing. A chat may lose
  // its oldest turns, as Ollama does, to keep going.
  const one = messages.length === 1
  if (one && need > cap * 1.15) throw tooLong(id, cap, need)
  const body = { model, messages: ollamaMessages(messages, o.system), stream: false, options: { num_ctx: ctxFor(need, i, cap) } }
  if (one) body.truncate = false
  // Turning thinking off is safe on a model that doesn't think (only asking one to think is refused).
  if (!o.think && i?.thinks !== false) body.think = false
  if (o.json) body.format = o.json
  if (o.tools?.length) body.tools = o.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }))
  const r = await fetch(`${OLLAMA()}/api/chat`, { method: 'POST', signal: until(o.signal, await callTime(id, text, 800)), headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const j = await r.json().catch(() => ({}))
  // Something at that address that speaks only the OpenAI-style API (a proxy, another server).
  if (r.status === 404 && !/model/i.test(String(j.error || ''))) return openaiStyle('Ollama', `${OLLAMA()}/v1/chat/completions`, {}, model, messages, o)
  if (!r.ok && tooLongSaid(j)) throw tooLong(id, body.options.num_ctx, need)
  if (!r.ok) throw failed('Ollama', r.status, j)
  if (j.prompt_eval_count > 200 || j.eval_count > 50) measured(id, j.prompt_eval_count > 200 && j.prompt_eval_duration ? j.prompt_eval_count / (j.prompt_eval_duration / 1e9) : null, j.eval_count > 50 && j.eval_duration ? j.eval_count / (j.eval_duration / 1e9) : null)
  const msg = j.message || {}
  const out = unthink(msg.content)
  const calls = (msg.tool_calls || []).filter((c) => c.function?.name).map((c, n) => ({ id: c.id || `call_${Date.now().toString(36)}_${n}`, name: c.function.name, args: parseArgs(c.function.arguments) }))
  if (!out && !calls.length) throw new Error(msg.thinking || msg.content ? `${model} only thought, and sent back no answer` : 'Ollama sent back an empty answer')
  return { text: out, calls, usage: usagelog.usageOf(j) }
}

// LM Studio: its OpenAI-style API (tools, a schema held to with `strict`), or for a plain one-off
// job on a model that thinks, its own chat API, the only one that can turn thinking off.
async function lmsChat(model, messages, o) {
  const id = `lmstudio:${model}`
  const [i, cap] = [await localInfo(id), await contextOf(id)]
  const text = allText(messages, o.system, o.tools)
  const need = tokensOf(text) + ANSWER
  const one = messages.length === 1
  if (one && need > cap * 1.15) throw tooLong(id, cap, need)
  const ms = await callTime(id, text, 800)
  if (one && !o.think && !o.json && !o.tools?.length && !pictures(messages[0]).length && i?.canStop) {
    const r = await fetch(`${LMS_ROOT()}/api/v1/chat`, { method: 'POST', signal: until(o.signal, ms), headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model, system_prompt: o.system, input: messages[0].text || '', reasoning: 'off', stream: false, store: false }) }).catch((e) => { if (e.name === 'AbortError' || e.name === 'TimeoutError') throw e; return null })
    const j = r ? await r.json().catch(() => ({})) : {}
    if (r?.ok) {
      const s = j.stats || {}
      measured(id, s.input_tokens > 200 && s.time_to_first_token_seconds ? s.input_tokens / s.time_to_first_token_seconds : null, s.total_output_tokens > 50 ? s.tokens_per_second : null)
      const out = unthink((j.output || []).filter((x) => x.type === 'message').map((x) => x.content).join('\n'))
      if (out) return { text: out, calls: [], usage: usagelog.usageOf(j) }
      throw new Error(`${model} sent back an empty answer`)
    }
    if (r && tooLongSaid(j)) throw tooLong(id, cap, need)
    // Anything else (an LM Studio without that API, a setting it turns down): the OpenAI-style API.
  }
  try { return await openaiStyle('LM Studio', `${LMSTUDIO()}/chat/completions`, {}, model, messages, { ...o, strict: true, ms }) } catch (e) {
    if (/context|n_ctx|too many tokens/i.test(e.message)) throw tooLong(id, cap, need)
    throw e
  }
}

// The local model built in (llm.js): llama-server's OpenAI-style API with its key, started with that
// model if it isn't running it, thinking off unless a chat lets it (chat_template_kwargs, as Gemma's
// and Qwen's templates read it), and how fast it read and wrote noted from its timings.
// While a coding agent works on another model here, its model answers instead (llm.js heldBy).
// In a chat, a process of its own, it's the server's that's asked (localchat.js), which says itself
// what went wrong; there's no saying how long an agent's turn before it takes, so it waits (Esc stops).
async function builtinChat(model, messages, o) {
  const id = llm.held() || `bridge:${model}`
  const mod = llm.findModel(id)
  const cap = await llm.context(id)
  const text = allText(messages, o.system, o.tools)
  const need = tokensOf(text) + ANSWER
  if (messages.length === 1 && need > cap * 1.15) throw tooLong(id, cap, need)
  const ms = await callTime(id, text, 800)
  // OpenAI's GPT-OSS Jinja template reads reasoning_effort rather than enable_thinking; keep quick
  // background jobs snappy on low effort while preserving enable_thinking for Gemma / Qwen templates.
  const chatTemplateKwargs = { enable_thinking: !!o.think, ...(mod?.reasoningEffort && !o.think ? { reasoning_effort: 'low' } : {}) }
  try {
    return await llm.use(({ url, key, name = 'bridge', fetch, waits = false }) => openaiStyle(llm.labelOf(id) || 'The local model', `${url}/v1/chat/completions`, bearer(key), name, messages, {
      ...o, fetch, ms: waits ? 12 * 60 * 60_000 : ms, extra: { chat_template_kwargs: chatTemplateKwargs },
      onStats: (t) => measured(id, t.prompt_n > 200 ? t.prompt_per_second : null, t.predicted_n > 50 ? t.predicted_per_second : null),
    }), id, { signal: o.signal })
  } catch (e) {
    if (tooLongSaid(e.body)) throw tooLong(id, e.body.error.n_ctx || cap, e.body.error.n_prompt_tokens || need)
    if (e.body?.error?.bridge) throw Object.assign(new Error(e.body.error.message), { status: e.status, detail: e.detail, failure: 'fail.model.other' })
    throw e
  }
}

// The model on this computer for Bridge AI's jobs that must stay here (the Chief of Staff's "local",
// Insights, pull request descriptions): the one picked in Settings › Model Providers, else one
// that's running already (no wait for it to load), else the first. { id, label, provider, picked,
// missing }: missing, a pick that isn't there now (Ollama or LM Studio closed, the model removed).
// The local model built in comes after your own Ollama's and LM Studio's.
export async function localModel(pick) {
  const list = (await models()).filter((m) => m.via === 'local').sort((a, b) => !!a.builtin - !!b.builtin)
  const hit = pick && list.find((m) => m.id === pick)
  if (hit) return { ...hit, picked: true, missing: null }
  let best = null
  for (const m of list) if (!m.builtin && (await localInfo(m.id))?.loaded) { best = m; break }
  best ||= list[0]
  return best ? { ...best, picked: false, missing: pick || null } : null
}
// Every model on this computer as Settings › Model Providers shows it: how much each takes at a time,
// whether it thinks, how big it is and how fast it's been here, and the one Bridge AI's jobs use.
export async function localModels(pick) {
  const list = (await models({ fresh: true })).filter((m) => m.via === 'local')
  const out = await Promise.all(list.map(async (x) => {
    const i = await localInfo(x.id, { fresh: true })
    const e = await estimate(x.id, '', 0)
    return { id: x.id, label: x.label, provider: x.provider, builtin: !!x.builtin, context: await contextOf(x.id), max: i?.max ?? null, loaded: i?.loaded ?? null, thinks: !!i?.thinks, billions: i?.billions ?? null, speed: speeds.get(x.id) || null, gpu: e?.gpu ?? null }
  }))
  const using = await localModel(pick).catch(() => null)
  return { models: out, pick: pick || null, using: using?.id || null, smallest: SMALLEST }
}
// Below this, meeting notes can't be written well: the instructions and the room for the answer
// alone take a quarter of it (meetings.js).
export const SMALLEST = 8192

// ---------- A reply ----------
// The model's next turn: { text, calls }. tools: [{ name, description, parameters }] (JSON Schema).
// json: a JSON Schema to hold the answer to, where the provider takes one (Ollama's format, LM
// Studio's and OpenAI-style APIs' response_format); others answer in plain text, as asked.
// think: let a model that thinks before answering do so (a chat); Bridge AI's own jobs don't wait.
// feature: the part of Bridge AI asking (usagelog.js FEATURES), noted with what the answer took;
// instead: { of, why }, the model it answers for, which couldn't (a job's fallback: modeljobs.js).
// noTools: with no tools at all, a sign-in's one-shot mode too (what places a meeting's action items,
// meetitems.js): one that can't be run so refuses (code 'tools').
// A model its provider has retired (livemodels.js retired) answers with the provider's current one
// (insteadOf), and so does one the provider says it doesn't know (a 404) when its current one then
// answers, which is remembered (learnGone): the answer says so, in retired ({ id, since, how,
// instead, provider, label, insteadLabel }), for the job to note and Settings to show.
// cache: the system prompt and tools are a job's own, the same each call (anthropicStyle).
// onPartial({ name, argsText, index }): a tool call's arguments as they're written (index: which call), where the provider's
// answer can be streamed (Anthropic's and OpenAI's own APIs); elsewhere it's never called.
// cli: for a sign-in's one-shot mode, one of its own models to answer with (Claude Code's 'haiku').
// onlyLean: a sign-in's, with its tools off or not at all (consult.js). exact: that model or none, not the
// one its provider has instead. stays: why no other account is used, at a limit.
export async function reply(id, messages, { signal, tools, system = SYSTEM, json = null, think = false, feature = null, instead = null, noTools = false, cache = false, onPartial = null, cli = null, onlyLean = false, exact = false, stays = null } = {}) {
  if (hiddenModel(id)) throw new Error(OFF)
  // Asked for from a phone: not to a provider elsewhere until you've allowed it there (aiconsent.js).
  aiConsent.needModel(id, feature)
  const started = Date.now()
  const ask = (m) => answer(m, messages, { signal, tools: canUseTools(m) && !noTools ? tools : null, system, json, think, noTools, cache, feature, cli, onlyLean, stays, ...(typeof onPartial === 'function' && !json ? { onPartial } : {}) })
  let gone = retiredInfo(id)
  if (gone && exact) throw Object.assign(new Error(`${gone.label} was retired by ${gone.provider}`), { code: 'missing' })
  let use = gone?.instead || id
  let got
  // One that failed is counted in the usage stats, by its cause (not one you stopped), and said in words.
  const failed = (e) => { if (!signal?.aborted) failures.fail(inWords(e, id), causeOf(e)); return e }
  try { got = await ask(use) } catch (e) {
    const [route, ...rest] = String(id || '').split(':')
    const other = !gone && !exact && unknownModel(e) && !signal?.aborted ? successorFor(route, rest.join(':')) || insteadOf(route, rest.join(':')) : null
    if (!other || other === id) throw failed(e)
    try { got = await ask(other) } catch { throw failed(e) }
    learnGone(route, rest.join(':'), e.detail || e.message)
    gone = retiredInfo(id)
    use = other
  }
  const { usage, ...r } = got
  usagelog.record({ id: use, feature, usage, ms: Date.now() - started, instead: instead || (gone ? { of: id, why: retiredWhy(gone) } : null) })
  // The usage counts, when they're shared: the model's family, how it was reached, what asked.
  counts.answered(use, feature, usage?.model, usage).catch(() => {})
  // (What it used goes back too, for a job that says what a run cost: a widget's.)
  return gone ? { ...r, usage, retired: gone } : { ...r, usage }
}

// ---------- Retired models ----------
// What a provider's retired or 404'd model falls back on: its current model from API/Vertex,
// MORE's fixed/fallback list or cached live list, Azure's first configured deployment, or Bedrock's
// first cached active model; null when there is no fallback to name (a sign-in, a local model, or
// an open-model host with no cached list yet).
export function insteadOf(route, skip = null) {
  const ok = (m) => m && m !== skip && !retired(route, m)
  if (API[route] && !API[route].local) {
    if (ok(API[route].model)) return `${route}:${API[route].model}`
    const alt = (API[route].also || []).find(ok)
    return alt ? `${route}:${alt}` : null
  }
  if (route === 'vertex') {
    const pick = VERTEX_MODELS.map(([id]) => id).find(ok)
    return pick ? `vertex:${pick}` : null
  }
  if (MORE[route]) {
    const m = MORE[route]
    const staticPick = [...(m.fixed || []), ...(m.fallback || [])].find(ok)
    if (staticPick) return `${route}:${staticPick}`
    const livePick = (kept(route)?.models || []).map((x) => x.id).find(ok)
    return livePick ? `${route}:${livePick}` : null
  }
  if (route === 'azure') {
    const dep = azure().deployments.find((d) => d && d !== skip)
    return dep ? `azure:${dep}` : null
  }
  if (route === 'bedrock') {
    const live = keptBedrock().map((x) => x.id).find(ok)
    return live ? `bedrock:${live}` : null
  }
  return null
}
// A retired model's successor in the catalog (livemodels.js successorOf: OpenAI's gpt-5-mini's is
// its current mini), as "<route>:<model>", when that one hasn't retired too; else null.
export function successorFor(route, model) {
  const next = successorOf(route, model)
  return next && next !== model && !retired(route, next) ? `${route}:${next}` : null
}
const nameIn = (id) => (cache.list || []).find((m) => m.id === id)?.label || nameOfId(id)
// Whether a model's provider has retired it, and what answers instead: { id, since ('YYYY-MM-DD' or
// null), how, instead, successor (instead is its successor, not just the provider's default),
// provider, label, insteadLabel }, or null. instead: its successor, else the provider's current
// model; retiredState gives one with nothing to answer instead too (instead null).
export function retiredState(id) {
  const [route, ...rest] = String(id || '').split(':')
  const model = rest.join(':')
  if (!model) return null
  const r = retired(route, model)
  if (!r) return null
  const next = successorFor(route, model)
  const other = insteadOf(route, model)
  const instead = next || (other && other !== id ? other : null)
  return { id, ...r, instead, successor: !!next, provider: routeInfo(route).label, label: called(model), insteadLabel: instead ? nameIn(instead) : null }
}
export function retiredInfo(id) {
  const g = retiredState(id)
  return g?.instead ? g : null
}
const longDay = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : null)
// In words: "Google retired gemini-2.5-pro on 1 December 2026, so Gemini 4 Neon, its current model,
// answers in its place." (Its successor, where the catalog names one: "OpenAI retired gpt-5-mini on
// 11 December 2026, so GPT-6.1 Terra, its successor, answers in its place.")
export function retiredWhy(g) {
  const on = g.how === 'refused' ? `doesn't know ${g.label}` : `retired ${g.label}${g.since ? ` on ${longDay(g.since)}` : ''}`
  return `${g.provider} ${on}, so ${g.insteadLabel}, its ${g.successor ? 'successor' : 'current model'}, answers in its place`
}
// The same, short, where it's picked and in a chat: "gpt-5-mini was retired on 11 Dec; using GPT-6.1
// Terra." With nothing to use instead, what to do.
const shortDay = (d) => { const at = new Date(`${d}T12:00:00`); return at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(at.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) }) }
export function retiredLine(g) {
  const was = g.how === 'refused' ? `${g.provider} no longer serves ${g.label}` : `${g.label} was retired${g.since ? ` on ${shortDay(g.since)}` : ''}`
  return g.instead ? `${was}; using ${g.insteadLabel}.` : `${was}, and ${g.provider} has no current model here to use instead: pick another.`
}
// Those of these models that have retired, each with its short line: { id: { ...retiredState, line } }.
export function retiredOf(ids) {
  const out = {}
  for (const id of new Set((ids || []).filter((x) => typeof x === 'string' && x.includes(':')))) {
    const g = retiredState(id)
    if (g) out[id] = { ...g, line: retiredLine(g) }
  }
  return out
}
async function answer(id, messages, o) {
  const { signal, system } = o
  const [route, ...rest] = String(id || '').split(':')
  const model = rest.join(':')
  if (route === 'cli') {
    if (!CLI[model]) throw new Error(`Can't chat through ${model}`)
    const r = await oneShot(model, asTranscript(messages), o.cli || null, {}, signal, { system, noTools: !!o.noTools, lean: isJob(o.feature), onlyLean: !!o.onlyLean, stays: o.stays || null, feature: o.feature })
    const text = String(r.text).trim()
    if (!text) throw new Error(`${adapter(model).label} sent back an empty answer`)
    return { text, calls: [], usage: r.usage }
  }
  if (route === 'anthropic') {
    const key = keyFor(API.anthropic)
    if (!key) throw new Error(`No Anthropic key saved. Add one in ${placeEn('providers')}.`)
    return anthropicStyle('Anthropic', `${anthropicUrl()}/v1/messages`, { 'x-api-key': key, 'anthropic-version': '2023-06-01' }, { model }, messages, { ...o, stream: typeof o.onPartial === 'function' })
  }
  if (route === 'ollama') return ollamaChat(model, messages, o)
  if (route === 'lmstudio') return lmsChat(model, messages, o)
  if (route === 'bridge') return builtinChat(model, messages, o)
  if (MORE[route]) {
    const key = env()[MORE[route].key]
    if (!key) throw new Error(`No ${MORE[route].label} key saved. Add one in ${placeEn('providers')}.`)
    return openaiStyle(MORE[route].label, `${MORE[route].base()}/chat/completions`, bearer(key), model, messages, o)
  }
  if (route === 'azure') {
    const a = azure()
    if (!a.key || !a.endpoint) throw new Error(`Azure OpenAI needs its key and endpoint. Add them in ${placeEn('providers')}.`)
    // A dated API version: the deployment's own URL. Otherwise the v1 API, with the deployment as the model.
    const dated = /^\d{4}-\d{2}-\d{2}/.test(a.version)
    const url = dated ? `${a.endpoint}/openai/deployments/${encodeURIComponent(model)}/chat/completions?api-version=${encodeURIComponent(a.version)}` : `${a.endpoint}/openai/v1/chat/completions`
    return openaiStyle(PROVIDER.azure, url, { 'api-key': a.key }, model, messages, o)
  }
  if (route === 'bedrock') return converse(model, messages, o)
  if (route === 'vertex') {
    const v = vertex()
    if (!v.project) throw new Error(`Vertex AI needs your Google Cloud project. Add it in ${placeEn('providers')}.`)
    if (v.bad) throw new Error(v.bad)
    const headers = await vertexHeaders()
    if (/^claude/.test(model)) return anthropicStyle(PROVIDER.vertex, `${v.root}/publishers/anthropic/models/${encodeURIComponent(model)}:rawPredict`, headers, { anthropic_version: 'vertex-2023-10-16' }, messages, o)
    return openaiStyle(PROVIDER.vertex, `${v.root}/endpoints/openapi/chat/completions`, headers, model, messages, o)
  }
  const a = API[route]
  if (!a || a.local || a.anthropic) throw new Error(`Unknown model "${id}". Type /models to see what you can use.`)
  const key = keyFor(a)
  if (!key) throw new Error(`No ${a.label} key saved. Add one in ${placeEn('providers')}.`)
  const base = route === 'openai' ? trim(env().OPENAI_BASE_URL || a.base) : a.base
  // (Streamed only from OpenAI itself, whose stream this reads as documented; elsewhere, whole.)
  return openaiStyle(PROVIDER[route] || a.label, `${base}/chat/completions`, bearer(key), model, messages, { ...o, stream: route === 'openai' && !env().OPENAI_BASE_URL && typeof o.onPartial === 'function' })
}
