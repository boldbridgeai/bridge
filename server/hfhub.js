// Hugging Face, for Open Models (llm.js): search and what's trending among models llama.cpp runs,
// the files of one of them, the first bytes of a file (what the model says of itself, gguf.js), and
// the download itself. Asked only when you press something: Search, Trending, a model, Download.
// Its API: huggingface.co/docs/hub/api (models, their files), /docs/hub/rate-limits, /docs/hub/models-gated.
//
// Your key (Settings › Model Providers › Hugging Face), if you've added one, is used only for a
// model that asks for it (its makers want you to agree to their terms first), and is sent only to
// huggingface.co: Hugging Face hands the download itself on to another address, which gets the
// request without it. A search never carries it.
//
// What comes back is other people's: names, sizes, licences and paths are held to what they can be
// before anything uses them (a word where words go, a number where numbers do, else it's left out),
// and nothing in it is shown as more than text.
import { placeEn } from '../shared/places.js'
import { factsOf, parseGguf, HEAD } from './gguf.js'

// BRIDGE_MODELS_URL (tests): where all of this goes instead.
export const hub = () => (process.env.BRIDGE_MODELS_URL || 'https://huggingface.co').replace(/\/+$/, '')
// A repository (owner/name), and one of its versions: a commit's full id, so what's downloaded is what
// was looked at, whatever its makers change since.
export const REPO = /^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9._-]{0,99}\/[A-Za-z0-9._-]{1,120}$/
export const REV = /^([0-9a-f]{40}|[0-9a-f]{64})$/i
export const SHA = /^[0-9a-f]{64}$/i
export const repoUrl = (repo) => `https://huggingface.co/${repo}`

let keyOf = () => ''
// Where your Hugging Face key is (index.js: providers.js's, else the environment's).
export const useKey = (fn) => { keyOf = fn }
const key = () => { try { return String(keyOf() || '').trim() } catch { return '' } }
export const hasKey = () => !!key()

// ---------- Asking ----------
const origin = (u) => { try { return new URL(u).origin } catch { return null } }
// One request, following where it's sent on to by hand: the key goes with it only while it's still
// at Hugging Face's own address, and it's never sent on to an address that isn't secure.
async function ask(url, { headers = {}, signal, withKey = false } = {}) {
  const home = origin(hub())
  let at = url
  for (let hops = 0; hops < 6; hops++) {
    const send = { 'user-agent': 'bridge-ai', ...headers, ...(withKey && key() && origin(at) === home ? { authorization: `Bearer ${key()}` } : {}) }
    const r = await fetch(at, { headers: send, signal, redirect: 'manual' })
    if (![301, 302, 303, 307, 308].includes(r.status)) return r
    const to = r.headers.get('location')
    await r.body?.cancel().catch(() => {})
    if (!to) throw new Error('Hugging Face sent the download on to nowhere. Try again.')
    const next = new URL(to, at)
    if (next.protocol !== 'https:' && !(next.protocol === 'http:' && home.startsWith('http:'))) throw new Error('Hugging Face sent the download on to an address that isn\'t secure, so it wasn\'t followed.')
    at = next.href
  }
  throw new Error('Hugging Face sent the download on too many times. Try again.')
}
// Asked without your key first, then with it where the model is one you have to be let in to.
// noKey: never with it (a look at what a search found: you haven't picked that model).
export async function get(url, { noKey = false, ...o } = {}) {
  const r = await ask(url, o)
  if ((r.status !== 401 && r.status !== 403) || noKey || !key()) return r
  await r.body?.cancel().catch(() => {})
  return ask(url, { ...o, withKey: true })
}
const problem = (message, code, more = {}) => Object.assign(new Error(message), { code, ...more })
// What a refusal means, and what to do about it. name: the model, as the page has it.
export function refused(r, { repo = null, name = repo || 'This model' } = {}) {
  if (r.status === 429) {
    const secs = Number(/\bt=(\d+)/.exec(r.headers.get('ratelimit') || '')?.[1]) || Number(r.headers.get('retry-after')) || 300
    const min = Math.max(1, Math.ceil(Math.min(secs, 3600) / 60))
    return problem(`Hugging Face has had many requests from this network. Try again in ${min} minute${min === 1 ? '' : 's'}.`, 'busy')
  }
  if (r.status === 401 || r.status === 403) {
    const url = repo ? repoUrl(repo) : null
    const gated = r.headers.get('x-error-code') === 'GatedRepo' || !key()
    if (!gated) return problem(`Hugging Face didn't accept your key. Check it in ${placeEn('providers')}, then try again.`, 'key', { url })
    return key()
      ? problem(`Your Hugging Face account hasn't been let in to ${name} yet. Open its page, ask for access or agree to its terms, then download it again.`, 'gated', { url })
      : problem(`The makers of ${name} ask you to agree to their terms first. Open its page on Hugging Face and agree, add your Hugging Face key in ${placeEn('providers')}, then download it again.`, 'gated', { url })
  }
  if (r.status === 404) return problem(repo ? `${name} isn't on Hugging Face any more.` : 'Hugging Face doesn\'t have that.', 'gone')
  return problem('Hugging Face didn\'t answer as it should. Try again in a minute.', 'hub')
}
// (Its answer can be long: hundreds of KB for a dozen models. Never endless.)
const MOST = 12 * 1024 * 1024
async function body(r, most) {
  const parts = []
  let n = 0
  for await (const c of r.body || []) {
    parts.push(c)
    n += c.length
    if (n >= most) break // (which cancels the rest)
  }
  return Buffer.concat(parts).subarray(0, most)
}
// about: { repo, name }, one model, which may ask for your key (get). None: a search, which never has it,
// also when it's turned away without.
async function json(url, about = null, { noKey = !about } = {}) {
  let r
  try { r = await get(url, { noKey, signal: AbortSignal.timeout(15_000) }) } catch (e) {
    if (e?.name === 'TimeoutError') throw problem('Hugging Face took too long to answer. Try again.', 'offline')
    if (/fetch failed/.test(e?.message || '')) throw problem('Can\'t reach Hugging Face. Check your internet connection and try again.', 'offline')
    throw e
  }
  if (!r.ok) {
    await r.body?.cancel().catch(() => {})
    // (Turned away without a key says nothing about yours.)
    throw !about && (r.status === 401 || r.status === 403) ? problem('Hugging Face didn\'t answer the search. Try again in a minute.', 'hub') : refused(r, about || {})
  }
  try { return JSON.parse((await body(r, MOST)).toString('utf8')) } catch { throw problem('Hugging Face didn\'t answer as it should. Try again in a minute.', 'hub') }
}

// ---------- Who made it ----------
// Makers' accounts on Hugging Face, by the name people know them by. Any other is shown as it is.
const MAKERS = {
  google: 'Google', 'meta-llama': 'Meta', 'meta-models': 'Meta', facebook: 'Meta', openai: 'OpenAI', microsoft: 'Microsoft', nvidia: 'NVIDIA', 'ibm-granite': 'IBM', ibm: 'IBM', apple: 'Apple', allenai: 'Ai2', amazon: 'Amazon', databricks: 'Databricks', servicenow: 'ServiceNow',
  qwen: 'Alibaba', 'alibaba-nlp': 'Alibaba', 'deepseek-ai': 'DeepSeek', mistralai: 'Mistral AI', 'zai-org': 'Z.ai', thudm: 'Z.ai', moonshotai: 'Moonshot AI', minimaxai: 'MiniMax', bytedance: 'ByteDance', 'bytedance-seed': 'ByteDance', tencent: 'Tencent', baidu: 'Baidu', 'xiaomimimo': 'Xiaomi',
  coherelabs: 'Cohere', cohereforai: 'Cohere', huggingfacetb: 'Hugging Face', 'liquidai': 'Liquid AI', tiiuae: 'TII', 'lgai-exaone': 'LG', 'upstage': 'Upstage', nousresearch: 'Nous Research', stabilityai: 'Stability AI', '01-ai': '01.AI', internlm: 'Shanghai AI Laboratory', openbmb: 'OpenBMB',
}
const text = (s, n) => (typeof s === 'string' ? s : '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim().slice(0, n)
const strings = (list) => [].concat(list ?? []).filter((x) => typeof x === 'string')
export const makerOf = (owner) => { const o = text(owner, 48); return Object.hasOwn(MAKERS, o.toLowerCase()) ? MAKERS[o.toLowerCase()] : o }
// Words in a name that only say how a model is packed or published, not which it is.
const PACKED = /^(gguf|i1|imatrix|ud|qat|mtp|it|instruct|chat|hf|bf16|fp16|fp8|f16|original|[iu]?q\d.*|\d+bit|k|m|s|l|xs|xl)$/
const words = (name) => String(name).toLowerCase().split(/[-_\s.]+/).filter((w) => w && !PACKED.test(w))
// Whether a repository's name is that model's, packed, and not one somebody made out of it.
const sameModel = (name, of) => { const a = words(name); const b = words(of); return b.length > 0 && b.every((w) => a.includes(w)) && a.every((w) => b.includes(w)) }
// Who made a model and who packed it for llama.cpp, from what its page says it was made from (its
// packager says so: nobody checks it). { by, packager, from, basedOn }: packager: null when the
// maker did; from: the model it is, at Hugging Face; basedOn: whose model somebody (by) changed to
// make this one, so the credit for it isn't given to a maker who hasn't seen it.
export function whoMade(repo, tags = [], card = null) {
  const owner = repo.split('/')[0]
  const tag = (kind) => strings(tags).find((t) => t.startsWith(`base_model:${kind}:`))?.slice(12 + kind.length)
  const bases = strings(card?.base_model)
  const packed = tag('quantized') || (!tag('finetune') && !tag('merge') && !tag('adapter') ? bases[0] : null)
  const from = packed && REPO.test(packed) ? packed : null
  const maker = from ? makerOf(from.split('/')[0]) : null
  if (from && sameModel(repo.split('/')[1], from.split('/')[1])) return { by: maker, packager: maker === makerOf(owner) ? null : text(owner, 48), from, basedOn: null }
  const base = from || tag('finetune') || tag('merge') || tag('adapter') || bases[0]
  const theirs = base && REPO.test(base) ? makerOf(base.split('/')[0]) : null
  return { by: makerOf(owner), packager: null, from: null, basedOn: theirs && theirs !== makerOf(owner) ? theirs : null }
}
// A licence in a word or two.
export function licenceOf(tags = [], card = null) {
  const tag = strings(tags).find((t) => t.startsWith('license:'))?.slice(8)
  const raw = text(strings([card?.license_name, tag, card?.license]).find(Boolean), 60)
  if (!raw || raw === 'other') return 'Open weights'
  if (/^apache-2\.0$/i.test(raw)) return 'Apache-2.0'
  if (/^mit$/i.test(raw)) return 'MIT'
  const named = /^(llama|gemma)([\d.]*)$/i.exec(raw)
  return named ? `${named[1][0].toUpperCase()}${named[1].slice(1).toLowerCase()}${named[2] ? ` ${named[2]}` : ''}` : raw
}
// A model's name for people: "Qwen3.5-4B-Instruct-GGUF" is "Qwen3.5 4B Instruct".
export const nameOf = (repo) => text(repo.split('/')[1].replace(/[-_.](i1[-_.])?GGUF$/i, '').replace(/[-_]+/g, ' '), 80) || repo

// ---------- Search and Trending ----------
// What's something to talk to, by what its page says it does. (No kind at all is left to the file.)
const TALKS = new Set(['text-generation', 'image-text-to-text', 'any-to-any', 'conversational', 'text2text-generation', 'question-answering', 'visual-question-answering'])
const shape = (m) => {
  const tags = Array.isArray(m.tags) ? strings(m.tags.slice(0, 200)) : []
  const g = m.gguf && typeof m.gguf === 'object' ? m.gguf : null
  const kind = typeof m.pipeline_tag === 'string' ? m.pipeline_tag : null
  const n = (v, most) => (Number.isFinite(v) && v > 0 && v < most ? v : null)
  // Something to talk to: its page says so or says nothing, and its file says how it's spoken to.
  const talks = kind && !TALKS.has(kind) ? false : g ? typeof g.chat_template === 'string' && !!g.chat_template : kind || tags.includes('conversational') ? true : null
  return {
    repo: m.id, name: nameOf(m.id), ...whoMade(m.id, tags, m.cardData), license: licenceOf(tags, m.cardData),
    downloads: n(m.downloads, 1e12) || 0, likes: n(m.likes, 1e9) || 0, gated: !!m.gated,
    updated: typeof m.lastModified === 'string' && /^\d{4}-\d\d-\d\d/.test(m.lastModified) ? m.lastModified.slice(0, 10) : null,
    rev: typeof m.sha === 'string' && REV.test(m.sha) ? m.sha : null,
    arch: typeof g?.architecture === 'string' && /^[\w.-]{1,40}$/.test(g.architecture) ? g.architecture : null,
    context: n(g?.context_length, 1e8), params: n(g?.total, 1e14), talks,
  }
}
const EXPAND = ['gguf', 'downloads', 'likes', 'gated', 'tags', 'pipeline_tag', 'cardData', 'lastModified', 'sha'].map((x) => `expand[]=${x}`).join('&')
// The models Hugging Face has for llama.cpp: what's trending, or those a search finds, most
// downloaded first. q may be a model's address or its owner/name.
export async function search({ q = '', trending = false, limit = 30 } = {}) {
  const said = text(q, 400).replace(/^(https?:\/\/)?(www\.)?huggingface\.co\//i, '').replace(/^models\//, '')
  const exact = said.split(/[/?#]/).length > 2 ? said.split(/[/?#]/).slice(0, 2).join('/') : said
  const query = REPO.test(exact) ? exact : text(q, 400)
  if (!trending && !query) return []
  if (query.length > 160) throw problem('That\'s too long to search for. Try a model\'s name.', 'query')
  const list = await json(`${hub()}/api/models?${trending ? '' : `search=${encodeURIComponent(query)}&`}filter=gguf&apps=llama.cpp&sort=${trending ? 'trendingScore' : 'downloads'}&direction=-1&limit=${limit}&${EXPAND}`)
  // (Trending is Hugging Face's own order. Ones its page marks as not for all audiences are left to a search.)
  return (Array.isArray(list) ? list : []).filter((m) => typeof m?.id === 'string' && REPO.test(m.id) && !(trending && Array.isArray(m.tags) && m.tags.includes('not-for-all-audiences'))).slice(0, limit)
    // (One that can't be read is left out; the rest of the search stands.)
    .flatMap((m) => { try { return [shape(m)] } catch { return [] } })
}
// One model: what its page says, and its files ([{ path, bytes, sha256 }]) at that version.
export async function repoInfo(repo) {
  const m = await json(`${hub()}/api/models/${repo}`, { repo, name: nameOf(repo) })
  return shape({ ...m, id: repo })
}
export async function files(repo, rev, { noKey = false } = {}) {
  const tree = await json(`${hub()}/api/models/${repo}/tree/${encodeURIComponent(rev)}?recursive=true`, { repo, name: nameOf(repo) }, { noKey })
  return (Array.isArray(tree) ? tree : [])
    .filter((x) => x?.type === 'file' && typeof x.path === 'string' && x.path.length <= 300 && !x.path.includes('..') && !/[\\\u0000-\u001f]/.test(x.path) && Number.isFinite(x.size) && x.size > 0 && x.size < 5e12)
    .map((x) => ({ path: x.path, bytes: x.size, sha256: typeof x.lfs?.oid === 'string' && SHA.test(x.lfs.oid) ? x.lfs.oid.toLowerCase() : null }))
}
export const fileUrl = (repo, rev, p) => `${hub()}/${repo}/resolve/${encodeURIComponent(rev)}/${String(p).split('/').map(encodeURIComponent).join('/')}`
// What a file says of the model in it (gguf.js factsOf): its first 64 KB are read and no more.
// { gguf: false } for one that isn't a model file at all.
export async function readHead(repo, rev, p, { ms = 10_000, noKey = false } = {}) {
  const r = await get(fileUrl(repo, rev, p), { noKey, headers: { range: `bytes=0-${HEAD - 1}` }, signal: AbortSignal.timeout(ms) })
  if (!r.ok) { await r.body?.cancel().catch(() => {}); throw refused(r, { repo, name: nameOf(repo) }) }
  const head = parseGguf(await body(r, HEAD))
  return head ? { gguf: true, ...(factsOf(head) || {}) } : { gguf: false }
}
