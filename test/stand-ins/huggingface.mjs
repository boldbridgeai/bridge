// A stand-in for Hugging Face, for the tests of Open Models (server/hfhub.js asks it in its place,
// with BRIDGE_MODELS_URL): its search and Trending, a model's page and files, and the files
// themselves, sent from another address as the real one does (its download host), so a test can see
// what each was sent. Everything is small and made up; nothing here is a real model.
//   startHub({ repos })  →  { url, cdn, repos, asked, sent, set, stop }
//   asked: each request it had: { host: 'hub' or 'cdn', path, query, range, auth }.
//   set: how it behaves now: { slow: ms between 100 KB pieces, cut: bytes after which one download
//   is cut off, limit: seconds of "too many requests", down: true to answer 500, signIn: true to turn
//   a search away unless it comes with a key }.
//   repos: REPOS below unless given. A repo: { id, base, kind, license, gated, tags, arch, meta,
//   chat, page (more for its page, over what's made of the rest;
//   "@@nested@@" there is sent as a list in a list, 20,000 deep), files: [{ path, size (what its page
//   says), real (bytes it really sends), noSum: true for one listed without a checksum }] }.
import http from 'node:http'
import crypto from 'node:crypto'

// A GGUF file's first bytes: its format, then the keys and values given ({ 'llama.block_count': 32 }).
export function ggufHead(meta, { tensors = 1 } = {}) {
  const parts = []
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b }
  const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b }
  const str = (s) => { const b = Buffer.from(s); return Buffer.concat([u64(b.length), b]) }
  const f32 = (n) => { const b = Buffer.alloc(4); b.writeFloatLE(n); return b }
  const val = (v) => (typeof v === 'string' ? [u32(8), str(v)] : typeof v === 'boolean' ? [u32(7), Buffer.from([v ? 1 : 0])]
    : Array.isArray(v) ? [u32(9), typeof v[0] === 'string' ? u32(8) : typeof v[0] === 'boolean' ? u32(7) : u32(4), u64(v.length), ...v.map((x) => (typeof x === 'string' ? str(x) : typeof x === 'boolean' ? Buffer.from([x ? 1 : 0]) : u32(x)))]
      : Number.isInteger(v) ? [u32(4), u32(v)] : [u32(6), f32(v)])
  const keys = Object.entries(meta)
  parts.push(Buffer.from('GGUF'), u32(3), u64(tensors), u64(keys.length))
  for (const [k, v] of keys) parts.push(str(k), ...val(v))
  return Buffer.concat(parts)
}
// A plain model's own numbers, as its file has them.
export const llamaMeta = ({ arch = 'llama', layers = 32, wide = 4096, heads = 32, kv = 8, context = 131072, chat = true, more = {} } = {}) => ({
  'general.architecture': arch, 'general.name': 'Stand-in', [`${arch}.block_count`]: layers, [`${arch}.context_length`]: context, [`${arch}.embedding_length`]: wide,
  [`${arch}.attention.head_count`]: heads, [`${arch}.attention.head_count_kv`]: kv, ...more, ...(chat ? { 'tokenizer.chat_template': '{{ messages }}' } : {}),
})
const REV = 'a'.repeat(40)
const MB = 1e6
export const REPOS = [
  { id: 'unsloth/Qwen3.5-4B-GGUF', base: 'Qwen/Qwen3.5-4B', license: 'apache-2.0', downloads: 305886, params: 4.2e9, meta: llamaMeta({ wide: 2560, heads: 20 }), files: [{ path: 'Qwen3.5-4B-Q4_K_M.gguf', size: 2740 * MB, real: 3 * MB }, { path: 'Qwen3.5-4B-Q8_0.gguf', size: 4480 * MB }, { path: 'Qwen3.5-4B-Q2_K.gguf', size: 1600 * MB }, { path: 'mmproj-F16.gguf', size: 672 * MB }] },
  { id: 'openai/gpt-oss-120b-GGUF', base: 'openai/gpt-oss-120b', license: 'apache-2.0', downloads: 90000, params: 116.8e9, meta: llamaMeta({ arch: 'gpt-oss', layers: 36, wide: 2880, heads: 64, more: { 'gpt-oss.attention.key_length': 64, 'gpt-oss.attention.value_length': 64, 'gpt-oss.attention.sliding_window': 128, 'gpt-oss.expert_count': 128, 'gpt-oss.expert_used_count': 4 } }), files: [{ path: 'gpt-oss-120b-MXFP4-00001-of-00002.gguf', size: 32000 * MB }, { path: 'gpt-oss-120b-MXFP4-00002-of-00002.gguf', size: 31387 * MB }] },
  { id: 'meta-llama/Llama-Gated-3B-GGUF', license: 'llama3.2', downloads: 41000, gated: 'manual', params: 3.2e9, meta: llamaMeta({ layers: 28, wide: 3072, heads: 24 }), files: [{ path: 'Llama-Gated-3B-Q4_K_M.gguf', size: 2020 * MB, real: 2 * MB }] },
  { id: 'someone/My-Own-Take-On-Qwen-4B-With-A-Name-That-Goes-On-And-On-Until-It-Is-Eighty-Letters-GGUF', base: 'Qwen/Qwen3.5-4B', license: 'other', downloads: 12, params: 4.2e9, meta: llamaMeta({ wide: 2560, heads: 20 }), files: [{ path: 'take-Q4_K_M.gguf', size: 2700 * MB }] },
  { id: 'nvidia/Brand-New-Kind-8B-GGUF', license: 'other', downloads: 800, params: 8e9, arch: 'nemochonk', meta: llamaMeta({ arch: 'nemochonk' }), files: [{ path: 'new-Q4_K_M.gguf', size: 4900 * MB }] },
  { id: 'nomic-ai/nomic-embed-text-GGUF', license: 'apache-2.0', downloads: 700000, params: 1e8, kind: 'sentence-similarity', arch: 'nomic-bert', chat: false, meta: llamaMeta({ arch: 'nomic-bert', chat: false }), files: [{ path: 'nomic-embed-text-Q8_0.gguf', size: 146 * MB }] },
]

const listen = (srv) => new Promise((r) => srv.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${srv.address().port}`)))
export async function startHub({ repos = REPOS, key = 'hf_let-me-in' } = {}) {
  const asked = []
  const set = { slow: 0, cut: 0, limit: 0, down: false, signIn: false }
  const by = new Map(repos.map((r) => [r.id, r]))
  // Each file's bytes: its header, then what fills it up to `real` (or 200 KB); its size and
  // checksum as its page says them: for a file with `real`, the true ones.
  const bytes = new Map()
  const bodyOf = (r, f) => {
    const k = `${r.id}/${f.path}`
    if (!bytes.has(k)) {
      const head = ggufHead(r.meta)
      const b = Buffer.alloc(Math.max(head.length, f.real || 200_000))
      for (let i = 0; i < b.length; i++) b[i] = (i * 31 + 7) & 255
      head.copy(b)
      bytes.set(k, b)
    }
    return bytes.get(k)
  }
  const sizeOf = (r, f) => (f.real ? bodyOf(r, f).length : f.size)
  const shaOf = (r, f) => (f.real ? crypto.createHash('sha256').update(bodyOf(r, f)).digest('hex') : crypto.createHash('sha256').update(f.path).digest('hex'))
  const page = (r) => ({
    id: r.id, sha: REV, downloads: r.downloads, likes: 10, gated: r.gated || false, lastModified: '2026-12-01T00:00:00.000Z', pipeline_tag: r.kind || 'text-generation',
    tags: ['gguf', `license:${r.license}`, ...(r.base ? [`base_model:${r.base}`, `base_model:quantized:${r.base}`] : []), ...(r.tags || [])],
    gguf: { total: r.params, architecture: r.arch || r.meta['general.architecture'], context_length: 131072, ...(r.chat === false ? {} : { chat_template: '{{ messages }}' }) },
    ...r.page,
  })
  const note = (host, req, u) => asked.push({ host, path: decodeURIComponent(u.pathname), query: u.searchParams.toString(), range: req.headers.range || null, auth: req.headers.authorization || null })
  const cdn = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1')
    note('cdn', req, u)
    const [, id, file] = /^\/([^/]+\/[^/]+)\/(.+)$/.exec(decodeURIComponent(u.pathname)) || []
    const r = by.get(id)
    const f = r?.files.find((x) => x.path === file)
    if (!f) { res.writeHead(404); res.end(); return }
    const b = bodyOf(r, f)
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '')
    const from = m ? Number(m[1]) : 0
    const part = b.subarray(from, m?.[2] ? Number(m[2]) + 1 : undefined)
    res.writeHead(m ? 206 : 200, { 'content-length': part.length })
    const cut = m?.[2] ? 0 : set.cut
    if (cut) set.cut = 0
    for (let o = 0; o < part.length; o += 100_000) {
      if (cut && o >= cut) { res.destroy(); return }
      res.write(part.subarray(o, Math.min(part.length, o + 100_000)))
      if (set.slow && !m?.[2]) await new Promise((r2) => setTimeout(r2, set.slow))
    }
    res.end()
  })
  const cdnUrl = await listen(cdn)
  const hub = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1')
    note('hub', req, u)
    const p = decodeURIComponent(u.pathname)
    const json = (o, status = 200, h = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...h }); res.end(JSON.stringify(o).replaceAll('"@@nested@@"', '['.repeat(20_000) + ']'.repeat(20_000))) }
    if (set.down) return json({ error: 'Internal Error - We are working hard to fix this as soon as possible!' }, 500)
    if (set.limit) return json({ error: 'We had to rate limit you' }, 429, { ratelimit: `"api";r=0;t=${set.limit}` })
    if (p === '/api/models') {
      if (set.signIn && !req.headers.authorization) return json({ error: 'Invalid username or password.' }, 401)
      const q = (u.searchParams.get('search') || '').toLowerCase()
      const found = repos.filter((r) => (q ? q.split(/\s+/).every((w) => r.id.toLowerCase().includes(w)) : true))
      return json(found.map(page))
    }
    const tree = /^\/api\/models\/([^/]+\/[^/]+)\/tree\/[^/]+$/.exec(p)
    if (tree) { const r = by.get(tree[1]); return r ? json(r.files.map((f) => ({ type: 'file', path: f.path, size: sizeOf(r, f), ...(f.noSum ? {} : { lfs: { oid: shaOf(r, f) } }) }))) : json({ error: 'Repository not found' }, 404) }
    const one = /^\/api\/models\/([^/]+\/[^/]+)$/.exec(p)
    if (one) { const r = by.get(one[1]); return r ? json(page(r)) : json({ error: 'Repository not found' }, 404) }
    const file = /^\/([^/]+\/[^/]+)\/resolve\/[^/]+\/(.+)$/.exec(p)
    const r = file && by.get(file[1])
    if (!r || !r.files.some((f) => f.path === file[2])) return json({ error: 'Entry not found' }, 404)
    // One you have to be let in to: only with a key that has been.
    if (r.gated && req.headers.authorization !== `Bearer ${key}`) return json({ error: `Access to model ${r.id} is restricted` }, req.headers.authorization ? 403 : 401, { 'x-error-code': 'GatedRepo' })
    res.writeHead(302, { location: `${cdnUrl}/${r.id}/${file[2]}` })
    res.end()
  })
  const url = await listen(hub)
  const stop = () => { for (const s of [hub, cdn]) { s.closeAllConnections?.(); s.close() } }
  return { url, cdn: cdnUrl, repos, key, asked, set, stop }
}
