// What a model file (GGUF) says about itself: its first bytes only, before any of it is downloaded.
// From it, how much memory the model takes for what it reads (its cache), which can be more than a
// quarter of the file again: Llama 3.1 8B's 4.9 GB takes 4.3 GB more to read 32K tokens at a time,
// Gemma 4 26B's 14.6 GB takes 1 GB. modelfit.js decides with it what fits a computer.
// The file is someone else's and not to be trusted: every length is checked against what was read,
// numbers are held to what a model could have, and one that makes no sense gives nothing.
// Format: github.com/ggml-org/ggml/blob/master/docs/gguf.md.

// How much of a file is read for it: the model's own numbers come first, its words (tokenizer) after.
export const HEAD = 64 * 1024
const SIZE = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 }
const STRING = 8
const LIST = 9
class Short extends Error {}

// The keys and values at the start of a GGUF file (b: its first bytes), as { version, tensors, meta,
// whole }, or null when it isn't one. whole: false when the bytes ended before its keys did; what
// came before then is there. Long lists (a tokenizer's words) are skipped over.
export function parseGguf(b) {
  if (!Buffer.isBuffer(b) || b.length < 24 || b.toString('latin1', 0, 4) !== 'GGUF') return null
  let o = 4
  const need = (n) => { if (!(n >= 0) || o + n > b.length) throw new Short() }
  const num = (t) => {
    need(SIZE[t])
    const p = o
    o += SIZE[t]
    switch (t) {
      case 0: return b.readUInt8(p)
      case 1: return b.readInt8(p)
      case 2: return b.readUInt16LE(p)
      case 3: return b.readInt16LE(p)
      case 4: return b.readUInt32LE(p)
      case 5: return b.readInt32LE(p)
      case 6: return b.readFloatLE(p)
      case 7: return b.readUInt8(p) !== 0
      case 10: return Number(b.readBigUInt64LE(p))
      case 11: return Number(b.readBigInt64LE(p))
      default: return b.readDoubleLE(p)
    }
  }
  const str = () => { const n = num(10); need(n); const s = b.toString('utf8', o, o + Math.min(n, 4096)); o += n; return s }
  const value = (t) => {
    if (t === STRING) return str()
    if (t !== LIST) { if (!SIZE[t]) throw new Short(); return num(t) }
    const of = num(4)
    const n = num(10)
    if (of === STRING) { for (let i = 0; i < n; i++) { const len = num(10); need(len); o += len } return null }
    if (!SIZE[of]) throw new Short()
    need(n * SIZE[of])
    if (n > 2048) { o += n * SIZE[of]; return null }
    return Array.from({ length: n }, () => num(of))
  }
  const version = num(4)
  if (version < 2 || version > 3) return null
  const tensors = num(10)
  const keys = num(10)
  const meta = Object.create(null)
  let whole = true
  try {
    for (let i = 0; i < Math.min(keys, 4096); i++) {
      const k = str()
      const v = value(num(4))
      if (v !== null && k.length <= 200) meta[k] = v
    }
  } catch (e) {
    if (!(e instanceof Short)) throw e
    whole = false
  }
  return { version, tensors, meta, whole }
}

const count = (v, most) => (Number.isFinite(v) && v >= 0 && v <= most ? Math.floor(v) : null)
// Families whose layers look back only a little way except every nth (n), where the file doesn't say
// which: as llama.cpp has them (src/models/*.cpp, b11960). first: the first of each n is the one
// that looks all the way back.
const EVERY = { gemma2: 2, gemma3: 6, gemma3n: 5, gemma4: 6, 'gpt-oss': 2, cohere2: 4, cohere2moe: 4, exaone4: 4, 'exaone-moe': 4, afmoe: 4, 'muse-glimmer': 4, olmo2: 4, plamo3: 8, smallthinker: 4, laguna: 4, llama4: 4 }
const FIRST = new Set(['cohere2moe', 'smallthinker', 'laguna'])
const WINDOW = { gemma2: 4096, exaone4: 4096, 'exaone-moe': 128, smallthinker: 4096, llama4: 8192 }
// Families where most layers keep a small running state instead, and every nth reads it all.
const RUNNING = { qwen35: 4, qwen35moe: 4, qwen3next: 4 }

// What the file says that matters here, or null when it doesn't add up:
//   arch: the model's family, as llama.cpp names it. context: the most it can read at a time.
//   cache: what it keeps for each token it reads, { per: bytes for each token, slide: bytes for each
//   of the last `window` tokens }. experts: { all, used } for a model that uses part of itself at a
//   time. chat: it says how a conversation is written for it (null: the bytes ended before that).
export function factsOf(head) {
  const meta = head?.meta
  const arch = typeof meta?.['general.architecture'] === 'string' && /^[\w.-]{1,40}$/.test(meta['general.architecture']) ? meta['general.architecture'] : null
  if (!arch) return null
  const g = (k) => meta[`${arch}.${k}`]
  const context = count(g('context_length'), 1e8)
  const layers = count(g('block_count'), 2000)
  const wide = count(g('embedding_length'), 1e6)
  const heads = g('attention.head_count')
  const kvHeads = g('attention.head_count_kv') ?? heads
  const at = (v, i) => count(Array.isArray(v) ? v[i] : v, 4096)
  const headsAt = (i) => at(heads, i)
  const keyLen = count(g('attention.key_length'), 65536)
  const valLen = count(g('attention.value_length'), 65536)
  const own = count(g('attention.shared_kv_layers'), 2000) || 0
  const every = Array.isArray(g('attention.sliding_window_pattern')) ? null : count(g('attention.sliding_window_pattern'), 1000) || EVERY[arch] || 0
  const pattern = Array.isArray(g('attention.sliding_window_pattern')) ? g('attention.sliding_window_pattern') : null
  // (Phi-3's file names a window llama.cpp doesn't use.)
  const window = arch === 'phi3' ? 0 : count(g('attention.sliding_window'), 1e8) || WINDOW[arch] || 0
  const running = RUNNING[arch] ? count(g('full_attention_interval'), 1000) || RUNNING[arch] : 0
  let cache = null
  if (layers && wide && heads != null) {
    let per = 0
    let slide = 0
    let fine = true
    for (let i = 0; i < layers - own; i++) {
      const kv = at(kvHeads, i)
      const h = headsAt(i)
      if (kv == null || h == null) { fine = false; break }
      if (!kv || (running && (i + 1) % running !== 0)) continue // (keeps a small running state, not each token)
      const len = h ? Math.floor(wide / h) : 0
      const slides = window > 0 && (pattern ? !!pattern[i] : every > 1 && (FIRST.has(arch) ? i % every !== 0 : (i + 1) % every !== 0))
      const k = (slides && count(g('attention.key_length_swa'), 65536)) || keyLen || len
      const v = (slides && count(g('attention.value_length_swa'), 65536)) || valLen || len
      // (Two bytes a number: how llama.cpp keeps it unless told otherwise.)
      if (slides) slide += kv * (k + v) * 2
      else per += kv * (k + v) * 2
    }
    if (fine && per + slide < 1e9) cache = { per, slide, window: slide ? window : 0 }
  }
  const all = count(g('expert_count'), 1e5) || 0
  const used = count(g('expert_used_count'), 1e5) || 0
  const template = meta['tokenizer.chat_template']
  return {
    arch, context: context || null, cache,
    experts: all > 1 && used > 0 && used < all ? { all, used } : null,
    chat: typeof template === 'string' ? true : head.whole ? false : null,
  }
}

// Bytes a model keeps for reading `ctx` tokens at a time (llama.cpp's KV cache; a layer that looks
// back only `window` tokens keeps those and the 512 being read).
export function cacheBytes(cache, ctx) {
  if (!cache) return 0
  const near = Math.min(ctx, Math.ceil(((cache.window || 0) + 512) / 256) * 256)
  return (cache.per || 0) * ctx + (cache.slide || 0) * near
}

// ---------- Which families this copy's llama.cpp runs, and which of them hold a conversation ----------
// From llama.cpp b11960's own list (src/llama-arch.cpp), the build scripts/llama.js pins: change
// both together. One that isn't here won't load, so it isn't offered.
export const RUNS = new Set(('llama llama4 deci falcon grok gpt2 gptj gptneox mpt baichuan starcoder refact bloom stablelm qwen qwen2 qwen2moe qwen2vl qwen3 flint qwen3moe qwen3next qwen3vl qwen3vlmoe qwen35 qwen35moe qwen4exp '
  + 'phi2 phi3 phimoe plamo plamo2 plamo3 codeshell orion internlm2 minicpm minicpm3 gemma gemma2 gemma3 gemma3n gemma4 starcoder2 mamba mamba2 maple jamba falcon-h1 xverse command-r cohere2 cohere2moe dbrx olmo olmo2 olmoe '
  + 'muse-glimmer muse-spark openelm arctic deepseek deepseek2 deepseek32 deepseek4 deepseek41 chatglm glm4 glm4moe glm-dsa bitnet jais jais2 nemotron nemotron_h nemotron_h_moe exaone exaone4 exaone-moe rwkv6 rwkv6qwen2 rwkv7 arwkv7 '
  + 'granite granitemoe granitehybrid graniteswitch granite_swa chameleon plm bailingmoe bailingmoe2 bailingmoe3 dots1 dots3note arcee afmoe laguna ernie4_5 ernie4_5-moe hunyuan-moe hunyuan-dense hunyuan_vl hy_v3 hy_v4 smollm3 gpt-oss '
  + 'lfm2 lfm2moe lfm3 smallthinker seed_oss grovemoe apertus minimax-01 minimax-m2 minimax-m3 cogvlm rnd1 pangu-embedded mistral3 mistral4 mimo2 step35 spark2_5 maincoder maion-coder kimi-linear kimi-k3 glm5-next talkie mellum nanbeige k2-horizon kolibri1').split(' '))
// Known to llama.cpp and not something to talk to: they turn text or sound into numbers, read
// pictures of pages, speak, or help another model along.
export const NOT_TALK = new Set('clip bert modern-bert nomic-bert nomic-bert-moe neo-bert jina-bert-v2 jina-bert-v3 eurobert sensenova_u1 clef vllm-decision2 gemma4-assistant gemma-embedding gemma-embedding2 deepseek2-ocr t5 t5encoder wavtokenizer-dec paddleocr llama-embed qwen3tts pockettts eagle3 dflash hrm_text dream llada llada-moe beam'.split(' '))
