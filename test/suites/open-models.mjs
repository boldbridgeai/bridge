// Open Models (src/components/models/; server/llm.js, modelfit.js, gguf.js, hfhub.js), in the browser
// named by BRIDGE_TEST_BROWSER, on a computer and a phone, with stand-ins for Hugging Face
// (stand-ins/huggingface.mjs: its pages at one address, its files at another) and llama-server.
// Nothing real is asked, downloaded or run. (The local model at work, its jobs, its checksums and
// where it isn't offered: builtin-model.mjs.)
//   A model file's own numbers, read from its first bytes: what it is, how much it reads, how much
//     memory that takes; and files made to break the reader, which it turns away at once.
//   The fit: runs well, tight or not at all, from the file's size, room for what it reads and what
//     the computer keeps for itself; on Macs, PCs with a graphics card and without.
//   What each needs: for every model there is, on seven kinds of computer and seventeen sizes of
//     memory, it runs here exactly when this computer has the least it says it needs: tight or better
//     at that size, and not at the one below.
//   The catalogue (shared/open-models.json, scripts/openmodels.mjs): right as it is, and what's wrong
//     with one that isn't; which models of a listing go on it; what a model keeps of what it reads,
//     from its config.json, as its file says it.
//   The list (src/components/models/list.js): a model once, best first, what the filters leave.
//   How fast: the estimate beside what was measured on an M4 with 24 GB (bridge-utils research), and
//     what was measured here in its place once it has answered.
//   Hugging Face: nothing asked of it until Search Hugging Face is pressed; the maker and packager
//     named; the file picked by itself; what isn't for chatting left out, and a kind that can't run
//     said; names, paths and sizes held to what they can be; a busy or broken Hugging Face said, with
//     what to do.
//   What's new there, looked at every day (scripts/newmodels.mjs): makers' own models people are
//     getting that this version can't run, or runs and doesn't suggest; no copies, no old ones.
//   What can't be checked isn't downloaded: a file listed without its SHA-256, a model whose page
//     doesn't say its version, a branch asked for in its place, and one put on the list before that
//     was asked for. A listing with something odd in it is left out or read without it, and the rest
//     of the search stands. A search turned away isn't sent again with your key.
//   The disk full half way through a download: that's what it says.
//   A model that asks you to agree first: what to do without a key, and with one that hasn't been let
//     in; your key goes to Hugging Face alone, never to the address its files come from.
//   A download: Pause keeps what came and Resume goes on from there; Cancel takes it away; another
//     model downloaded leaves the one Bridge AI's jobs use as it is.
//   Too little memory free: said before a chat with it, and while it's loaded.
//   Run on Hugging Face: only with your key and where Hugging Face runs it, and only after saying
//     what leaves the computer and who bills it.
//   The page: from the sidebar, ⌘K, Settings and a link; one table, ten rows on a laptop's screen,
//     filtered as you type; a row opened, with what it needs in full; a model from the catalogue
//     downloaded and chatted with; Chat, Use for Bridge AI's Jobs and Remove; where none can run, why,
//     and the list with what each needs; a name of 80 letters; the phone's, at 390 and 320 points, with
//     nothing too small to tap, cut short or off the screen.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { startKit, checks, until, sleep, browser, page, shot, phoneFaults, spills, tapPlace, withoutCutOff, OUT, TEST, IS_MAC } from '../lib/harness.mjs'
import { openPicker, pickerSide, pickerRows } from '../lib/picker.mjs'
import { startHub, ggufHead, llamaMeta, REPOS } from '../stand-ins/huggingface.mjs'

const { ok, done } = checks('open-models')
process.env.BRIDGE_HOME = path.join(OUT, 'kits', 'open-models-rules')
const gguf = await import('../../server/gguf.js')
const fitting = await import('../../server/modelfit.js')
const hub = await import('../../server/hfhub.js')
const llm = await import('../../server/llm.js')
const list = await import('../../src/components/models/list.js')
const near = (a, b, part) => Math.abs(a - b) <= b * part

// ---------- A model file's own numbers ----------
{
  const facts = (meta) => gguf.factsOf(gguf.parseGguf(ggufHead(meta)))
  const plain = facts(llamaMeta())
  // (Llama 3.1 8B: 32 layers of 8 × 128 numbers, twice, two bytes each: 131,072 bytes a token.)
  ok(plain.arch === 'llama' && plain.context === 131072 && plain.chat === true && plain.cache.per === 131072 && gguf.cacheBytes(plain.cache, 32768) === 131072 * 32768, 'a file\'s first bytes say what it is, how much it can read, and how much memory each word it reads takes', plain)
  const moe = facts(REPOS[1].meta)
  ok(moe.experts?.all === 128 && moe.experts.used === 4 && moe.cache.window === 128 && moe.cache.slide > 0, 'and one that uses a part of itself for each word, or looks back a little way only, says so', moe)
  ok(facts(llamaMeta({ chat: false })).chat !== true, 'one that isn\'t spoken to has no way to be, in its file')
  // Made to break it: too short, counts and lengths far past its end, lists in lists, noise.
  const huge = (at, n) => { const b = Buffer.from(ggufHead(llamaMeta())); b.writeBigUInt64LE(BigInt(n), at); return b }
  const bad = [Buffer.alloc(0), Buffer.from('GGUF'), Buffer.from('<html>not a model</html>'), huge(16, '18446744073709551615'), huge(24, '18446744073709551615'), huge(24, '9007199254740993'), ggufHead(llamaMeta()).subarray(0, 60), Buffer.concat([ggufHead({}).subarray(0, 16), Buffer.from([1, 0, 0, 0, 0, 0, 0, 0]), Buffer.from([1, 0, 0, 0, 0, 0, 0, 0, 97, 9, 0, 0, 0, 9, 0, 0, 0]), Buffer.alloc(9, 255)]), ...Array.from({ length: 200 }, (_, i) => Buffer.concat([ggufHead(llamaMeta()).subarray(0, 24 + i), crypto.randomBytes(400)]))]
  const t0 = Date.now()
  let threw = null
  for (const b of bad) { try { gguf.factsOf(gguf.parseGguf(b) || { meta: {}, whole: false }) } catch (e) { threw = e.message } }
  ok(!threw && Date.now() - t0 < 2000, 'files made to break the reader are turned away, quickly, and none of them stops it', { threw, ms: Date.now() - t0 })
  ok(gguf.parseGguf(bad[2]) === null && gguf.parseGguf(bad[0]) === null, 'something that isn\'t a model file is said not to be one')
}

// ---------- The fit, and how fast ----------
const MAC = (gb) => ({ platform: 'darwin', arch: 'arm64', memGB: gb * 1.0737 })
const PC = (gb) => ({ platform: 'win32', arch: 'x64', memGB: gb * 1.0737 })
{
  const of = (id) => llm.MODELS.find((m) => m.id === id)
  const level = (id, m, o) => fitting.fitOf(of(id), m, o).level
  const off = llm.MODELS.filter((m) => fitting.memoryFor(m) !== m.memGB)
  ok(!off.length, 'the memory each curated model\'s row says is the least one it\'s a good fit with, from its own numbers', off.map((m) => [m.id, m.memGB, fitting.memoryFor(m)]))
  const m4 = { gpu: 'Apple M4' }
  ok(level('gemma-4-26b-a4b', MAC(16), m4) === 'no' && level('gemma-4-26b-a4b', MAC(24), m4) === 'tight' && level('gemma-4-26b-a4b', MAC(32), m4) === 'good', 'a 14.6 GB model: too big with 16 GB, tight with 24, a good fit with 32')
  // (What a real M4 with 24 GB says of its graphics' memory, macOS 27.)
  const said = { gpu: 'Apple M4', gpuMB: 18186 }
  ok(level('gemma-4-26b-a4b', MAC(24), said) === 'tight' && level('gpt-oss-20b', MAC(24), said) === 'good' && fitting.largestGB(MAC(24), said) === 14, 'the same, however much of the memory macOS says graphics may use', [level('gemma-4-26b-a4b', MAC(24), said), level('gpt-oss-20b', MAC(24), said), fitting.largestGB(MAC(24), said)])
  const card = { gpu: 'NVIDIA GeForce RTX 4070', gpuMB: 12282 }
  ok(level('gemma-4-e4b', PC(16), card) === 'good' && level('gemma-4-31b', PC(32), card) === 'good' && level('gpt-oss-120b', PC(64), { gpu: 'NVIDIA GeForce RTX 4060', gpuMB: 8188 }) === 'tight' && level('llama-3.3-70b', PC(32), card) === 'no' && !llm.fitNeeds(of('gemma-4-26b-a4b'), PC(32), { gpu: null }).ok, 'with a graphics card: what fits in its memory is a good fit, what spills out of it goes by how much of the computer\'s memory it takes, and what needs one is no fit without', [level('gemma-4-e4b', PC(16), card), level('gemma-4-31b', PC(32), card), level('llama-3.3-70b', PC(32), card)])
  // How fast it is isn't how it fits: one that fits and writes slower than people read is said to be slow.
  const pace = (id, m, o) => fitting.inWords(fitting.speedRange(of(id), m, { ...o, need: fitting.fitOf(of(id), m, o).need }))
  ok(fitting.isSlow(pace('llama-3.3-70b', PC(64), card)) && !fitting.isSlow(pace('gemma-4-26b-a4b', PC(32), card)) && !fitting.isSlow(null), 'a 42 GB model beside a 12 GB card fits in 64 GB of memory and is slow; the 14.6 GB one isn\'t', [pace('llama-3.3-70b', PC(64), card), pace('gemma-4-26b-a4b', PC(32), card)])
  const pick = (m, gpu, gpuMB) => llm.recommend(m, { gpu, gpuMB })?.id
  ok(pick(PC(8), 'NVIDIA GeForce RTX 4070', 12282) === 'gemma-4-e4b' && pick(PC(16), 'NVIDIA GeForce RTX 4070', 12282) === 'gemma-4-e4b' && pick(PC(16), 'NVIDIA GeForce RTX 4080', 16376) === 'gpt-oss-20b' && pick(PC(24), 'NVIDIA GeForce RTX 4090', 24564) === 'gemma-4-26b-a4b', 'a larger one than the computer\'s memory asks for is recommended only where the card holds all of it')
  ok(pick(PC(64), 'NVIDIA GeForce RTX 4070', 12282) === 'gemma-4-26b-a4b' && pick(PC(96), 'NVIDIA GeForce RTX 4070', 12282) === 'gpt-oss-120b', 'and never one that would be slow')
  const small = fitting.fitOf(of('gemma-4-e2b'), MAC(8), { gpu: 'Apple M2' })
  ok(small.level === 'good' && small.ctx === 16384 && fitting.pagesOf(32768) === 40, 'less to read at a time where there\'s less memory; 32K of it is about 40 pages', small)
  const up = [8, 16, 24, 32, 64].map((g) => fitting.largestGB(MAC(g), m4))
  ok(up.every((n, i) => !i || n > up[i - 1]) && up[2] === 14, '"Runs models up to about": 14 GB with 24 GB of memory, more with more', up)
  // Only what's been tried is marked as good enough for a coding agent.
  const marked = llm.MODELS.filter((m) => m.agents).map((m) => [m.id, ...m.agents].join(' '))
  ok(marked.join() === 'gpt-oss-20b codex claude', 'the models said to be good enough for a coding agent are the ones tried with it', marked)
  // The measured ones (1 November, an M4 with 24 GB): tokens a second.
  const M4 = [MAC(24), { gpu: 'Apple M4', gpuMB: 16384 }]
  const MEASURED = [['Gemma 4 E2B', of('gemma-4-e2b'), 48], ['Qwen3.5 4B', { bytes: 2.74e9 }, 27], ['Qwen3.5 2B', { bytes: 1.28e9 }, 54.5], ['GPT-OSS 20B', of('gpt-oss-20b'), 28]]
  const est = MEASURED.map(([n, m, was]) => [n, Math.round(fitting.tokensPerSecond(m, ...M4) * 10) / 10, was])
  ok(est.every(([, e, was]) => near(e, was, 0.15)), 'the estimates are within 15% of what was measured on an M4', est)
  const oss = fitting.fitOf(of('gpt-oss-20b'), ...M4)
  ok(oss.level === 'good' && oss.ctx === 32768 && fitting.roomToStart(oss.need) >= 14.9, 'GPT-OSS 20B on it: a good fit, as measured (24 December), and the 14.9 GB it took is asked to be free before it starts', oss)
  const range = fitting.inWords(fitting.speedRange(of('gemma-4-e2b'), ...M4))
  ok(range.low < range.high && range.low <= 48 * 0.75 && range.high >= 48 * 0.75, 'said as a round range, in words, with the measured speed inside it', range)
}

// ---------- What each needs ----------
const ALL = [...llm.MODELS, ...llm.catalogue()]
{
  const SIZES = [4, 6, 8, 12, 14, 16, 18, 24, 32, 36, 48, 64, 96, 128, 192, 256, 512]
  const KINDS = {
    'Apple silicon': [{ platform: 'darwin', arch: 'arm64' }, () => ({ gpu: 'Apple M4' })],
    'Apple silicon, as macOS says what graphics may use': [{ platform: 'darwin', arch: 'arm64' }, (g) => ({ gpu: 'Apple M4', gpuMB: Math.round(g * 1024 * 0.76) })],
    'an Intel Mac': [{ platform: 'darwin', arch: 'x64' }, () => ({})],
    'a PC with its processor alone': [{ platform: 'win32', arch: 'x64' }, () => ({})],
    'a PC whose graphics share its memory': [{ platform: 'win32', arch: 'x64' }, () => ({ gpu: 'Intel(R) Iris(R) Xe Graphics', gpuMB: 8000 })],
    'a PC with an 8 GB card': [{ platform: 'win32', arch: 'x64' }, () => ({ gpu: 'NVIDIA GeForce RTX 4060', gpuMB: 8188 })],
    'a PC with a 24 GB card': [{ platform: 'linux', arch: 'x64' }, () => ({ gpu: 'NVIDIA GeForce RTX 4090', gpuMB: 24564 })],
  }
  const smallest = llm.MODELS.find((m) => m.id === llm.DEFAULT)
  for (const [kind, [at, gpu]] of Object.entries(KINDS)) {
    const off = []
    for (const gb of SIZES) for (const m of ALL) {
      const here = { ...at, memGB: gb * 1.0737 }
      const f = llm.fitNeeds(m, here, gpu(gb))
      const n = fitting.needsFor(m, here, gpu(gb), smallest)
      const enough = n.least != null && n.least <= gb
      // (One it has the memory for and no graphics: it says that, and the memory it needs all the same.)
      if (f.code === 'gpu') continue
      if (f.ok !== enough || (f.ok && (f.level === 'good') !== (n.well != null && n.well <= gb)) || (n.well != null && n.well < n.least)) off.push([m.label, gb, f.level, n])
    }
    ok(!off.length, `${kind}: every model runs here exactly when this computer has the least it says it needs, and well with what it says it runs well with`, off.slice(0, 5))
  }
  // As a person would check it: a computer with the least, and one a size smaller.
  const o = { gpu: 'Apple M4' }
  const least = (m) => fitting.needsFor(m, MAC(24), o, smallest).least
  const wrong = ALL.filter((m) => {
    const n = least(m)
    const under = n ? fitting.SOLD[fitting.SOLD.indexOf(n) - 1] || 6 : 512
    return (n && !llm.fitNeeds(m, MAC(n), o).ok) || llm.fitNeeds(m, MAC(under), o).ok
  })
  ok(!wrong.length && least(llm.MODELS.find((m) => m.id === 'gemma-4-26b-a4b')) === 24, `each of the ${ALL.length}, on a Mac: tight or better with the least it needs, and not with a size less`, wrong.map((m) => [m.label, least(m)]))
  const cards = Object.fromEntries(['gemma-4-e2b', 'gpt-oss-20b', 'gpt-oss-120b'].map((id) => [id, fitting.cardFor(llm.MODELS.find((m) => m.id === id))]))
  ok(cards['gemma-4-e2b'] === 4 && cards['gpt-oss-20b'] === 16 && cards['gpt-oss-120b'] === 96, 'and the graphics card that holds all of it', cards)
  const four = ALL.filter((m) => llm.fitNeeds(m, MAC(6), o).ok).map((m) => m.label)
  ok(!four.length && /needs 8 GB of memory; this computer has 6 GB$/.test(llm.fitNeeds(ALL.find((m) => m.label === 'Qwen3 0.6B'), MAC(6), o).why || ''), 'a computer without room for the smallest one Bridge AI suggests runs none, and each says what it needs', four)
}

// ---------- The catalogue ----------
{
  const { checkOpen, configFacts, goodAt, labelOf, modelsIn, sameAs } = await import('../../scripts/openmodels.mjs')
  const file = JSON.parse(fs.readFileSync(path.join(TEST, '..', 'shared', 'open-models.json'), 'utf8'))
  const wrong = checkOpen(file)
  ok(!wrong.length && file.models.length >= 60 && file.models.length <= 120, `the catalogue: ${file.models.length} models, each with a name, a maker, a licence, a pinned version, files with their SHA-256 and what fits it to a computer`, wrong)
  const twice = llm.catalogue().filter((m) => llm.MODELS.some((x) => x.label === m.label || sameAs(x.repo, x.by) === sameAs(m.from)))
  ok(!twice.length && new Set(ALL.map((m) => m.id)).size === ALL.length, 'none of them one Bridge AI suggests itself, and none twice', twice.map((m) => m.label))
  const one = file.models[0]
  const bad = (more) => checkOpen({ models: [{ ...one, ...more }, ...file.models.slice(1)] }).join()
  ok(/not pinned/.test(bad({ rev: 'main' })) && /without its size or checksum/.test(bad({ files: [{ ...one.files[0], sha256: null }] })) && /without its size/.test(bad({ files: [{ ...one.files[0], path: '../x.gguf' }] })) && /doesn't run/.test(bad({ arch: 'nemochonk' })) && /no name/.test(bad({ label: '<b>x</b>' })) && /what it keeps/.test(bad({ cache: null })) && /good at/.test(bad({ good: ['pictures'] })) && /twice/.test(bad({ label: file.models[1].label })) && /can't be right/.test(checkOpen({ models: [] }).join()), 'one that isn\'t right is refused, saying why: a branch, no checksum, a path that climbs out, a kind that can\'t run, odd words, no numbers, the same twice, an empty list')

  // Which of a listing go on it.
  const m = (id, of, more = {}) => ({ id, downloads: 100, tags: [...(of ? [`base_model:quantized:${of}`] : []), 'license:mit'], pipeline_tag: 'text-generation', gguf: { architecture: 'llama', total: 8e9, context_length: 4096, chat_template: 'x' }, ...more })
  const found = modelsIn([
    m('unsloth/Fine-8B-Instruct-2501-GGUF', 'mistralai/Fine-8B-Instruct-2501'), m('unsloth/Fine-8B-Instruct-2507-GGUF', 'mistralai/Fine-8B-Instruct-2507'), m('somebody/Fine-8B-Instruct-2507-GGUF', 'mistralai/Fine-8B-Instruct-2507', { downloads: 900 }),
    m('nvidia/Own-8B-GGUF', null, { downloads: 5000 }), m('someone/Their-Own-8B-GGUF'), m('someone/Uncensored-8B-GGUF', null, { tags: ['base_model:finetune:nvidia/Own-8B'] }),
    m('unsloth/Odd-8B-GGUF', 'nvidia/Odd-8B', { gguf: { architecture: 'nemochonk', total: 8e9, chat_template: 'x' } }), m('unsloth/Closed-8B-GGUF', 'nvidia/Closed-8B', { gated: 'manual' }), m('unsloth/Speech-8B-GGUF', 'nvidia/Speech-8B'),
    m('unsloth/Known-8B-GGUF', 'nvidia/Known-8B'), m('unsloth/Looks-VL-8B-GGUF', 'nvidia/Looks-VL-8B'), m('unsloth/Tiny-100M-GGUF', 'nvidia/Tiny-100M', { gguf: { architecture: 'llama', total: 1e8, chat_template: 'x' } }), m('unsloth/Base-8B-GGUF', 'nvidia/Base-8B', { gguf: { architecture: 'llama', total: 8e9 } }), null, { id: '../../x' },
  ], { runs: new Set(['llama']), notTalk: new Set(), already: new Set([sameAs('nvidia/Known-8B')]) })
  ok(found.map((x) => `${x.from} ${x.by} ${x.downloads} ${x.packages.map((p) => p.repo).join('+')}`).join('|') === 'nvidia/Own-8B-GGUF NVIDIA 5000 nvidia/Own-8B-GGUF|mistralai/Fine-8B-Instruct-2507 Mistral AI 1100 unsloth/Fine-8B-Instruct-2507-GGUF', 'from a listing: makers\' own models this llama.cpp runs, the most downloaded first, every packager\'s copy counted, the newest of a dated one, packed by someone we know; not what somebody made out of one, a kind that can\'t run, one you have to be let in to, one for speech or pictures, a tiny one, or one suggested already', found)
  ok(labelOf('google/gemma-3-12b-it') === 'Gemma 3 12B' && labelOf('nvidia/NVIDIA-Nemotron-3-Nano-4B-BF16') === 'Nemotron 3 Nano 4B' && labelOf('Qwen/Qwen3-30B-A3B-Instruct-2507') === 'Qwen3 30B-A3B 2507', 'by the names people know them by')
  ok(goodAt({ from: 'a/New-Coder-30B', billions: 30, context: 8192 }).join() === 'coding' && goodAt({ from: 'a/New-2B', billions: 2, context: 262144 }).join() === 'quick,writing,long', 'one of a family nobody has looked at yet: what its name and numbers say it\'s good at, no more')

  // From config.json, what the file itself says (the curated ones' own, read from their files).
  const kinds = (n, f) => Array.from({ length: n }, (_, i) => f(i))
  const CONFIGS = {
    'llama-3.1-8b': ['llama', { num_hidden_layers: 32, hidden_size: 4096, num_attention_heads: 32, num_key_value_heads: 8, max_position_embeddings: 131072 }],
    'gemma-4-12b': ['gemma4', { text_config: { num_hidden_layers: 48, hidden_size: 3840, num_attention_heads: 16, num_key_value_heads: 8, num_global_key_value_heads: 1, head_dim: 256, global_head_dim: 512, sliding_window: 1024, max_position_embeddings: 262144, layer_types: kinds(48, (i) => (i % 6 === 5 ? 'full_attention' : 'sliding_attention')) } }],
    'gpt-oss-20b': ['gpt-oss', { num_hidden_layers: 24, hidden_size: 2880, num_attention_heads: 64, num_key_value_heads: 8, head_dim: 64, sliding_window: 128, max_position_embeddings: 131072, num_local_experts: 32, num_experts_per_tok: 4, layer_types: kinds(24, (i) => (i % 2 ? 'full_attention' : 'sliding_attention')) }],
    'nemotron-3.5-lightning-30b': ['nemotron_h_moe', { num_hidden_layers: 52, hidden_size: 2688, num_attention_heads: 32, num_key_value_heads: 2, head_dim: 128, max_position_embeddings: 1048576, n_routed_experts: 128, num_experts_per_tok: 6, hybrid_override_pattern: 'MEMEM*EMEMEM*EMEMEM*EMEMEM*EMEMEM*EMEMEMEM*EMEMEMEME' }],
  }
  const cacheOf = Object.entries(CONFIGS).map(([id, [arch, c]]) => [id, configFacts(c, arch)?.cache, llm.MODELS.find((x) => x.id === id).cache])
  ok(cacheOf.every(([, a, b]) => JSON.stringify(a) === JSON.stringify(b)), 'what a model keeps of what it reads, worked out from its config.json, is what its file says: a plain one, ones that look back a little way, and one that seldom does', cacheOf)
  ok([null, {}, [], { num_hidden_layers: 'x' }, { text_config: 3 }].every((c) => !configFacts(c, 'llama')?.cache), 'and nothing is made of one that doesn\'t say')
}

// ---------- The list ----------
{
  const m = (id, more) => ({ id, label: id, by: 'Maker', repo: `x/${id}`, level: 'good', least: 16, billions: 8, active: 8, mb: 5000, out: '2026-01-01', good: ['writing'], words: { low: 10, high: 15 }, ...more })
  const s = { models: [m('Plain 8B'), m('Best 20B', { recommended: true, billions: 20 }), m('Here 2B', { have: true, using: true, mb: 900 }), m('Other File', { custom: true, repo: 'x/Shared' })], hidden: [m('Huge 70B', { level: 'no', code: 'memory', least: 64 })] }
  const rest = [m('Tight 24B', { level: 'tight', billions: 24, untried: true }), m('Slow 24B', { slow: true, words: { low: 2, high: 3 }, billions: 24 }), m('Old 8B', { out: '2024-01-01', untried: true, mb: 100 }), m('Shared', { repo: 'x/Shared' }), m('Plain 8B'), m('Larger 30B', { level: 'no', code: 'memory', least: 32, good: ['coding'], words: null })]
  const all = list.together(s, rest)
  ok(all.length === 9 && all.filter((x) => x.id === 'Plain 8B').length === 1 && !all.some((x) => x.id === 'Shared'), 'a model once, whichever list it\'s on, and once also when another of its files is here', all.map((x) => x.id))
  const names = (l) => l.map((x) => x.id).join(', ')
  const best = names(list.sorted(all, 'best'))
  ok(best === 'Here 2B, Other File, Best 20B, Plain 8B, Old 8B, Tight 24B, Slow 24B, Larger 30B, Huge 70B', 'best first: what\'s here, the one recommended, what runs well, tight, slowly, and what needs more, the least of it first', best)
  ok(names(list.sorted(all, 'small')).startsWith('Here 2B, Other File, Old 8B') && list.sorted(all, 'fast').at(-1).id === 'Larger 30B' && list.sorted(all, 'new').at(-1).id === 'Old 8B', 'or the smallest, fastest or newest, what\'s here still on top', names(list.sorted(all, 'fast')))
  const kept = new Set(['Here 2B'])
  ok(names(list.sorted(all.map((x) => (x.id === 'Old 8B' ? { ...x, downloading: { percent: 3 } } : x)), 'best', kept)) === names(list.sorted(all, 'best', kept)), 'a row stays where it is as its download starts')
  const f = list.filtered(all, {})
  ok(f.of === 9 && f.fit === 7 && f.rows.length === 7 && list.filtered(all, { here: false }).rows.length === 9, 'Runs on this computer: seven of the nine; off, all of them', { of: f.of, fit: f.fit, rows: names(f.rows) })
  ok(names(list.filtered(all, { good: 'coding', here: false }).rows) === 'Larger 30B' && list.filtered(all, { good: 'coding' }).rows.length === 0, 'what it\'s good at')
  const has = (label, q) => list.matches({ label, by: 'Alibaba', packager: 'unsloth', repo: 'unsloth/Qwen3-8B-GGUF' }, q)
  ok(has('Qwen3 8B', 'qwen 3') && has('Qwen3 8B', 'ALIBABA 8b') && has('Qwen3 8B', 'unsloth/Qwen3-8B-GGUF') && !has('Qwen3 8B', 'qwen 70b') && has('GPT-OSS 20B', 'gptoss'), 'found by its name, its maker or its packager, however it\'s typed')
}

// ---------- Who made it, and Hugging Face's answers held to what they can be ----------
{
  const who = (repo, ...tags) => hub.whoMade(repo, tags)
  const a = who('unsloth/Qwen3.5-4B-GGUF', 'base_model:quantized:Qwen/Qwen3.5-4B')
  ok(a.by === 'Alibaba' && a.packager === 'unsloth' && a.basedOn === null, 'a packed copy: its maker, and who packed it', a)
  const b = who('someone/Uncensored-Qwen-GGUF', 'base_model:quantized:Qwen/Qwen3.5-4B')
  ok(b.by === 'someone' && b.basedOn === 'Alibaba' && !b.packager, 'one somebody made out of another\'s: theirs, from a model by its maker, never the maker\'s own', b)
  ok(!hub.REPO.test('../../etc/passwd') && !hub.REPO.test('a/../b') && !hub.REPO.test('a/b/c') && !hub.REPO.test('a b/c') && hub.REPO.test('unsloth/Qwen3.5-4B-GGUF'), 'only owner/name is a repository')
  ok(hub.nameOf(`x/${'Long-'.repeat(40)}GGUF`).length <= 80 && !/[\u202e\u0000]/.test(hub.licenceOf([], { license_name: 'odd\u202e\u0000name' })), 'names are kept to 80 letters, and letters that turn text around are taken out')
}

const STAND_IN = path.join(TEST, 'stand-ins', 'llama-server.mjs')
const KEY = 'hf_let-me-in'
const SMALL = crypto.randomBytes(2_000_000)
const E2B = llm.MODELS.find((m) => m.id === 'gemma-4-e2b')
const BIG = llm.MODELS.find((m) => m.id === 'gemma-4-26b-a4b')
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex')
// A computer: 24 GB unless said, Hugging Face's stand-in, Gemma 4 E2B already downloaded (a small
// file standing in for it) unless none, and the models Hugging Face runs for a key as had just now.
// two: Gemma 4 26B-A4B downloaded as well.
const kitEnv = (site, { machine = {}, none = false, hosted = false, two = false, ...more } = {}) => ({ data, bin }) => {
  const own = path.join(data, 'catalog.json')
  fs.mkdirSync(data, { recursive: true })
  const small = (m) => ({ files: [{ name: m.files[0].name, bytes: SMALL.length, sha256: sha(SMALL) }] })
  fs.writeFileSync(own, JSON.stringify({ 'gemma-4-e2b': small(E2B), ...(two ? { 'gemma-4-26b-a4b': small(BIG) } : {}) }))
  for (const m of none ? [] : two ? [E2B, BIG] : [E2B]) {
    const dir = path.join(data, 'models', 'llm', m.id)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, m.files[0].name), SMALL)
  }
  if (two) fs.writeFileSync(path.join(data, 'models', 'llm', 'speeds.json'), JSON.stringify({ 'gemma-4-26b-a4b': { read: 60, write: 4, gpu: 'Apple M4' } }))
  if (hosted) {
    fs.mkdirSync(path.join(data, 'cache'), { recursive: true })
    const at = Date.now()
    fs.writeFileSync(path.join(data, 'cache', 'model-lists.json'), JSON.stringify({ huggingface: { fp: sha(`huggingface\n\n${KEY}`).slice(0, 16), at, tried: at, models: [{ id: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B' }, { id: 'mistralai/Devstral-2-123B-Instruct-2512', label: 'Devstral 2 123B' }, { id: 'zai-org/GLM-4.5-Air', label: 'GLM 4.5 Air' }] } }))
  }
  return {
    BRIDGE_MACHINE: JSON.stringify({ memGB: 25.8, freeMB: 312_000, freeMemGB: 14, ...machine }), BRIDGE_LLM_MODELS: own, BRIDGE_MODELS_URL: site.url, HF_TOKEN: '',
    BRIDGE_LLAMA_SERVER: STAND_IN, BRIDGE_LLAMA_LOG: path.join(path.dirname(bin), 'llama.log'), ...more,
  }
}
const err = (kit, p, body, method) => kit.api(p, body, method).then(() => null, (e) => e.message)
const row = async (kit, id) => (await kit.api('/llm')).models.find((m) => m.id === id)
const search = (kit, q) => kit.api(`/llm/hf/search?q=${encodeURIComponent(q)}`)
const found = (r, repo) => r.results.find((x) => x.repo === repo)
const QWEN = 'unsloth/Qwen3.5-4B-GGUF'
const GATED = 'meta-llama/Llama-Gated-3B-GGUF'
const LONG = REPOS[3].id
const want = (r) => ({ hf: { repo: r.repo, rev: r.rev, files: r.pick.files } })

// ---------- What's new there, looked at every day (scripts/newmodels.mjs) ----------
{
  const { look, report, familiesIn } = await import('../../scripts/newmodels.mjs')
  const now = Date.parse('2026-12-27T12:00:00Z')
  const m = (id, arch, of, more = {}) => ({ id, createdAt: '2026-12-18T00:00:00Z', downloads: 1000, tags: of ? [`base_model:quantized:${of}`] : [], gguf: { architecture: arch, total: 30e9, chat_template: 'x' }, ...more })
  const newest = { tag: 'v9', families: ['llama', 'brandnew', 'clip'] }
  const go = (found, o = {}) => look({ found, suggested: ['Muse Glimmer 30B'], newest, now, runs: new Set(['llama']), notTalk: new Set(['clip', 'bert']), ...o })
  const r = go([
    m('unsloth/Muse-Glimmer-1.5-30B-GGUF', 'llama', 'meta-models/Muse-Glimmer-1.5-30B'), m('someone/Muse-Glimmer-1.5-30B-GGUF', 'llama', 'meta-models/Muse-Glimmer-1.5-30B'),
    m('unsloth/Muse-Glimmer-30B-GGUF', 'llama', 'meta-models/Muse-Glimmer-30B'), m('nvidia/New-4B-GGUF', 'brandnew'), m('nvidia/Odd-4B-GGUF', 'odd'),
    m('someone/My-Own-7B-GGUF', 'odd'), m('someone/Muse-Uncensored-GGUF', 'llama', null, { tags: ['base_model:finetune:meta-models/Muse-Glimmer-1.5-30B'] }),
    m('nvidia/Old-4B-GGUF', 'odd', null, { createdAt: '2026-01-01T00:00:00Z' }), m('nvidia/Reads-Pages-GGUF', 'bert'), m('nvidia/Bare-GGUF', 'odd', null, { gguf: { architecture: 'odd' } }), { id: '../../x' }, null,
  ].filter(Boolean))
  ok(r.cant.map((x) => x.model).join() === 'nvidia/New-4B-GGUF,nvidia/Odd-4B-GGUF' && r.cant[0].inNewest === true && r.cant[1].inNewest === false, 'each day: the makers\' own new models that this version can\'t run are found, and whether the newest llama.cpp does', JSON.stringify(r.cant))
  ok(r.could.length === 1 && r.could[0].model === 'meta-models/Muse-Glimmer-1.5-30B' && r.could[0].downloads === 2000, 'and those it runs and doesn\'t suggest, once however many have packed them; none made out of another', JSON.stringify(r.could))
  ok(r.more.join() === 'brandnew' && /can't run these yet/.test(report(r)) && /Nothing to do/.test(report(go([m('unsloth/Muse-Glimmer-30B-GGUF', 'llama', 'meta-models/Muse-Glimmer-30B')]))), 'said in words, also when there\'s nothing to do')
  const odd = report(go([m('nvidia/New-4B-GGUF', 'odd', null, { cardData: { license_name: 'x](https://example.com)\n::error::<b>' } })]))
  ok(!/::error|https:\/\/example|<b>/.test(odd), 'nothing of a page\'s own words can be a link or a command in it', odd)
  ok(go([m('nvidia/New-4B-GGUF', 'brandnew')], { newest: null }).cant[0].inNewest === null, 'without llama.cpp\'s list, it says it couldn\'t be asked')
  ok(familiesIn('const std::map<llm_arch, const char *> LLM_ARCH_NAMES = {\n    { LLM_ARCH_LLAMA, "llama" },\n    { LLM_ARCH_NEW,  "brand-new" },\n    { LLM_ARCH_UNKNOWN, "(unknown)" },\n};\n').join() === 'llama,brand-new', 'llama.cpp\'s families are read from its own list')
}

// ---------- Hugging Face, by its server ----------
// With 24 GB, a Mac runs models up to about 14 GB well (its graphics use two thirds of the memory);
// a computer with Linux or Windows, its own chip's name shown, up to about 16 GB.
const UP_TO = IS_MAC ? 14 : 16
const site = await startHub({ key: KEY })
const kit = await startKit('open-models', { env: kitEnv(site) })
try {
  await kit.api('/setup', { name: 'Tester' })
  const s = await kit.api('/llm')
  ok(s.computer.memGB === 24 && (IS_MAC ? s.computer.chip === 'Apple M4' : !!s.computer.chip) && s.computer.upToGB === UP_TO && s.computer.freeDisk > 3e11 && s.computer.freeMemGB === 14 && !s.computer.processorOnly, 'this computer: its chip, its memory, how large a model it runs well, the room on its disk', s.computer)
  ok(s.models[0].id === 'gpt-oss-20b' && s.models[0].recommended && s.models.every((m) => m.level === 'good' || m.level === 'tight') && s.hidden.every((m) => m.level === 'no' && m.least > 24), 'each model with how it fits, those too big with the memory they\'d need', s.models.map((m) => [m.id, m.level]))
  const others = (await kit.api('/llm/catalog')).models
  ok(others.length === llm.catalogue().length && others.every((m) => m.untried && m.label && m.by && m.mb > 0 && (m.level === 'no' ? m.why && (m.least == null || m.least > 24) : m.least <= 24 && m.words)) && others.some((m) => m.level === 'good') && others.some((m) => m.level === 'no'), 'the catalogue: each with how it fits here and what it needs, the two agreeing', others.filter((m) => (m.level === 'no') !== (m.least == null || m.least > 24)).map((m) => [m.label, m.level, m.least]))
  await kit.api('/chat/models?refresh=1')
  await sleep(300)
  ok(site.asked.length === 0, 'and Hugging Face hasn\'t been asked for anything', site.asked)

  const t = await search(kit, 'gguf')
  const q = found(t, QWEN)
  ok(q?.name === 'Qwen3.5 4B' && q.by === 'Alibaba' && q.packager === 'unsloth' && q.license === 'Apache-2.0' && q.pick.file === 'Qwen3.5-4B-Q4_K_M.gguf' && q.pick.level === 'good' && q.pick.words && q.pick.files.length === 1, 'a search: each model\'s name, maker, licence, and the file for this computer picked by itself', q)
  const big = found(t, 'openai/gpt-oss-120b-GGUF')
  ok(big?.pick && !big.pick.fits && big.pick.parts === 2 && big.pick.least === 96 && big.pick.well === 96 && big.pick.bytes > 63e9, 'one too big for it says so, its parts counted as one, with the memory it needs', big?.pick)
  ok(!found(t, 'nomic-ai/nomic-embed-text-GGUF') && t.left === 1, 'one that isn\'t for chatting is left out, and counted', t.left)
  ok(found(t, 'nvidia/Brand-New-Kind-8B-GGUF')?.code === 'new' && /can't run yet\.$/.test(found(t, 'nvidia/Brand-New-Kind-8B-GGUF').why), 'one of a kind llama.cpp doesn\'t know yet is said to be')
  ok(t.results.findIndex((r) => !r.pick?.fits) >= t.results.filter((r) => r.pick?.fits).length, 'what runs here first', t.results.map((r) => [r.repo, !!r.pick?.fits]))
  ok(site.asked.every((a) => !a.auth) && site.asked.filter((a) => a.host === 'cdn').every((a) => /^bytes=0-65535$/.test(a.range || '')), 'looking reads no more than the first 64 KB of a file, and sends no key', site.asked.filter((a) => a.host === 'cdn').map((a) => a.range))
  const bySite = await search(kit, `https://huggingface.co/${QWEN}`)
  ok(bySite.results.length === 1 && bySite.results[0].repo === QWEN, 'a model\'s address, pasted, finds it')
  const none = await search(kit, 'nothing of that name')
  ok(none.results.length === 0 && none.left === 0, 'a search with nothing there answers with nothing')
  const files = await kit.api(`/llm/hf/files?repo=${encodeURIComponent(QWEN)}`)
  ok(files.files.length === 3 && files.files[0].recommended && files.files.some((f) => f.rough) && !files.files.some((f) => /mmproj/.test(f.file)), 'a model\'s files, for whoever wants to choose: the one picked first, the parts that aren\'t models left out', files.files.map((f) => [f.file, f.level, !!f.rough]))

  // Busy, broken: said, with what to do; and right again after.
  site.set.limit = 240
  const busy = await err(kit, '/llm/hf/search?q=busy')
  ok(/^Hugging Face has had many requests from this network\. Try again in 4 minutes\.$/.test(busy || ''), 'asked too often: it says so, and when to try again', busy)
  site.set.limit = 0
  site.set.down = true
  ok(/didn't answer as it should\. Try again/.test(await err(kit, '/llm/hf/search?q=down') || ''), 'Hugging Face with a problem of its own: said')
  site.set.down = false

  // What's asked to be downloaded is held to what it can be.
  for (const [what, hf] of [
    ['a path that climbs out', { repo: QWEN, rev: q.rev, files: [{ name: '../../x.gguf', path: '../../x.gguf', bytes: 10 }] }],
    ['a repository that isn\'t one', { repo: '../../../etc', rev: 'main', files: [{ name: 'x.gguf', bytes: 10 }] }],
    ['a size that isn\'t one', { repo: QWEN, rev: q.rev, files: [{ name: q.pick.file, bytes: -5 }] }],
    ['a file the model doesn\'t have', { repo: QWEN, rev: q.rev, files: [{ name: 'other.gguf', bytes: 10 }] }],
    ['a kind that can\'t run', { repo: 'nvidia/Brand-New-Kind-8B-GGUF', rev: q.rev, files: [{ name: 'new-Q4_K_M.gguf', bytes: 4900e6 }] }],
  ]) ok(!!(await err(kit, '/llm/download', { hf })) && !(await kit.api('/llm')).models.some((m) => m.custom), `${what}: turned away, and nothing downloads`)

  // A download: paused, gone on with, and there; the model Bridge AI's jobs use stays.
  site.set.slow = 60
  await kit.api('/llm/download', want(q))
  const part = await until(async () => { const m = await row(kit, q.pick.id); return m?.downloading?.percent > 5 && m }, 15000, 60)
  ok(part?.downloading.total === q.pick.bytes && part.downloading.got > 0 && part.by === 'Alibaba' && part.custom, 'a download from Hugging Face: how much of it has come', part?.downloading)
  await kit.api('/llm/pause', { model: q.pick.id })
  const held = await until(async () => { const m = await row(kit, q.pick.id); return m?.paused && m }, 5000, 60)
  const n = site.asked.length
  await sleep(500)
  ok(held && !held.downloading && held.paused.got > 0 && site.asked.length === n, 'Pause: it stops, and what came stays', held?.paused)
  site.set.slow = 0
  await kit.api('/llm/download', { model: q.pick.id })
  const got = await until(async () => { const m = await row(kit, q.pick.id); return m?.have && m }, 15000, 100)
  ok(!!got && site.asked.filter((a) => a.host === 'cdn').at(-1).range === `bytes=${held.paused.got}-`, 'Resume: only the rest is asked for, and it\'s checked and here', site.asked.at(-1))
  const after = await kit.api('/llm')
  ok(after.using?.id === 'gemma-4-e2b' && (await kit.api('/chat/models?refresh=1')).models.some((m) => m.id === `bridge:${q.pick.id}` && m.via === 'local'), 'the one in use for Bridge AI\'s jobs stays in use; the new one is in every model list beside it', after.using)
  await kit.api('/settings', { llmModel: q.pick.id }, 'PATCH')
  ok((await kit.api('/llm')).using?.id === q.pick.id, 'until you choose the new one')
  await kit.api('/settings', { llmModel: 'gemma-4-e2b' }, 'PATCH')
  const gone = await kit.api(`/llm?model=${encodeURIComponent(q.pick.id)}`, null, 'DELETE')
  ok(!gone.models.some((m) => m.id === q.pick.id) && !fs.existsSync(path.join(kit.data, 'models', 'llm', q.pick.id)) && gone.using?.id === 'gemma-4-e2b', 'Remove: its file is gone, and it\'s off the list')

  // One that asks you to agree first.
  const g = found(await search(kit, 'gated'), GATED)
  ok(g?.gated && g.by === 'Meta' && g.pick?.fits, 'one you have to be let in to says so before you press Download', g)
  const start = async (r) => { await kit.api('/llm/download', want(r)).catch(() => {}); return err(kit, '/llm/download', want(r)) }
  const noKey = await start(g)
  ok(/^The makers of Llama Gated 3B ask you to agree to their terms first\. Open its page on Hugging Face and agree, add your Hugging Face key in Settings › Agents & Models › Model Providers, then download it again\.$/.test(noKey || ''), 'without a key: what to do, in a line', noKey)
  await kit.api('/providers/huggingface', { values: { HF_TOKEN: 'hf_somebody-else' } }, 'PUT')
  const notYet = await start(g)
  ok(/hasn't been let in to Llama Gated 3B yet/.test(notYet || ''), 'with a key that hasn\'t been let in: that', notYet)
  await kit.api('/providers/huggingface', { values: { HF_TOKEN: KEY } }, 'PUT')
  site.asked.length = 0
  await kit.api('/llm/download', want(g))
  ok(!!(await until(async () => (await row(kit, g.pick.id))?.have, 15000, 100)), 'with one that has: it downloads')
  const cdn = site.asked.filter((a) => a.host === 'cdn')
  ok(cdn.length > 0 && cdn.every((a) => !a.auth) && site.asked.some((a) => a.host === 'hub' && a.auth === `Bearer ${KEY}`), 'and the key went to Hugging Face alone, not to the address its files come from', site.asked.map((a) => [a.host, a.path, !!a.auth]))
  ok(site.asked.filter((a) => a.host === 'hub' && a.auth).every((a) => a.path.includes(GATED)), 'and only for the model that asked for it')
  ok(!kit.log().includes(KEY), 'nor is it in the log')
} catch (e) { ok(false, `crashed: ${e.stack}`); console.log(kit.log().slice(-1500)) } finally { kit.stop() }

// ---------- What can't be checked, odd listings, and a disk that fills ----------
{
  const MB = 1e6
  const file = (path, more) => ({ path, size: 2 * MB, real: 2 * MB, ...more })
  const plain = (id, more) => ({ id, license: 'mit', downloads: 9, params: 4e9, meta: llamaMeta({ wide: 2560, heads: 20 }), files: [file(`${id.split('/')[1]}-Q4_K_M.gguf`)], ...more })
  const odd = ['@@nested@@', { a: 1 }]
  const hf = await startHub({ key: KEY, repos: [
    plain('good/Fine-4B-GGUF', { files: [file('Fine-4B-Q4_K_M.gguf', { real: 30 * MB })] }),
    plain('nosum/Bare-4B-GGUF', { files: [file('Bare-4B-Q4_K_M.gguf', { noSum: true })] }),
    plain('nosum/Half-4B-GGUF', { files: [file('Half-4B-Q4_K_M.gguf', { noSum: true }), file('Half-4B-Q5_K_M.gguf')] }),
    plain('norev/Unsaid-4B-GGUF', { page: { sha: 'main' } }),
    plain('odd/Words-4B-GGUF', { page: { tags: odd, cardData: { license_name: odd, base_model: odd }, gguf: { total: odd, architecture: odd, context_length: odd, chat_template: 'x' }, downloads: odd, lastModified: odd } }),
    plain('constructor/Name-4B-GGUF'),
  ] })
  const BARE = 'nosum/Bare-4B-GGUF'
  const OLD = { id: 'hf-old-4b', label: 'Old 4B', by: 'nosum', license: 'MIT', mb: 2, memGB: 4, context: 4096, custom: true, repo: BARE, rev: 'main', files: [{ name: 'Bare-4B-Q4_K_M.gguf', bytes: 2 * MB }] }
  let disk
  const k = await startKit('open-models-checked', { env: (at) => {
    const env = kitEnv(hf)(at)
    fs.writeFileSync(path.join(at.data, 'models', 'llm', 'custom.json'), JSON.stringify([OLD]))
    disk = path.join(path.dirname(at.bin), 'disk')
    fs.writeFileSync(disk, '300000000000')
    return { ...env, HF_TOKEN: KEY, BRIDGE_TEST_DISK: disk, BRIDGE_TEST_DISK_ROOTS: at.data, NODE_OPTIONS: `--import ${pathToFileURL(path.join(TEST, 'stand-ins', 'disk.mjs')).href}` }
  } })
  try {
    await k.api('/setup', { name: 'Tester' })
    const r = await search(k, '4b')
    const fine = found(r, 'good/Fine-4B-GGUF')
    const bare = found(r, BARE)
    ok(fine?.pick?.fits && fine.rev === 'a'.repeat(40) && found(r, 'constructor/Name-4B-GGUF')?.by === 'constructor', 'one with its version and checksum is offered, by its own maker whatever they\'re called', r.results.map((x) => [x.repo, x.by, x.code]))
    const words = found(r, 'odd/Words-4B-GGUF')
    ok(r.results.length === 6 && words?.name === 'Words 4B' && words.license === 'Open weights' && words.downloads === 0 && words.updated === null, 'a listing with lists and objects where words and numbers go is read without them, and the rest of the search stands', words)
    ok(!bare?.pick && bare?.code === 'nosum' && /^Hugging Face lists no checksum for Bare-4B-Q4_K_M\.gguf, so there's no way to check/.test(bare.why || ''), 'one whose file is listed without a checksum isn\'t offered, and says why', bare)
    ok(found(r, 'nosum/Half-4B-GGUF')?.pick?.file === 'Half-4B-Q5_K_M.gguf', 'where another of its files has one, that one is picked', found(r, 'nosum/Half-4B-GGUF'))
    const unsaid = found(r, 'norev/Unsaid-4B-GGUF')
    ok(!unsaid?.pick && unsaid?.code === 'norev' && /doesn't say which version of Unsaid 4B this is/.test(unsaid.why || ''), 'nor one whose page doesn\'t say its version', unsaid)
    const list = await k.api(`/llm/hf/files?repo=${encodeURIComponent(BARE)}`)
    ok(list.files.length === 1 && !list.files[0].fits && list.files[0].noSum, 'among its files it\'s there, not to be downloaded', list.files)

    const at = 'a'.repeat(40)
    const one = [{ name: 'Bare-4B-Q4_K_M.gguf', bytes: 2 * MB }]
    const asks = [
      await err(k, '/llm/download', { hf: { repo: BARE, rev: at, files: one } }),
      await err(k, '/llm/download', { hf: { repo: BARE, rev: at, files: [{ ...one[0], sha256: '1'.repeat(64) }] } }),
      await err(k, '/llm/download', { hf: { ...want(fine).hf, rev: 'main' } }),
      await err(k, '/llm/download', { hf: { ...want(fine).hf, rev: undefined } }),
      await err(k, '/llm/download', { model: OLD.id }),
    ]
    ok(/lists no checksum/.test(asks[0] || '') && /lists no checksum/.test(asks[1] || '') && /doesn't say which version/.test(asks[2] || '') && /doesn't say which version/.test(asks[3] || '') && /^Old 4B was added without its checksums/.test(asks[4] || ''), 'asked for all the same: a file without a checksum (or with one of the asker\'s own), a branch, no version, and one on the list from before: each refused, in words', asks)
    await sleep(400)
    const llmDir = path.join(k.data, 'models', 'llm')
    ok(!hf.asked.some((a) => a.host === 'cdn' && a.range !== 'bytes=0-65535') && !fs.readdirSync(llmDir).some((d) => /bare|old/i.test(d)), 'and nothing of them came', hf.asked.filter((a) => a.host === 'cdn'))

    // (With your key saved: it goes only for a model you picked that asks for it.)
    hf.asked.length = 0
    hf.set.signIn = true
    const away = await err(k, '/llm/hf/search?q=my+private+words')
    hf.set.signIn = false
    ok(/^Hugging Face didn't answer the search\. Try again in a minute\.$/.test(away || '') && hf.asked.length === 1 && !hf.asked[0].auth, 'a search turned away without your key isn\'t sent again with it, and says nothing about your key', { away, asked: hf.asked })

    hf.set.slow = 60
    await k.api('/llm/download', want(fine))
    await until(async () => (await row(k, fine.pick.id))?.downloading?.got > 0, 15000, 60)
    fs.writeFileSync(disk, '0')
    const fullOf = await until(async () => { const d = (await row(k, fine.pick.id))?.downloading; return d?.error && d }, 15000, 100)
    ok(/^The disk filled up before the download was done\./.test(fullOf?.error || '') && fullOf.code === 'space', 'the disk full half way: that\'s what it says', fullOf)
    fs.writeFileSync(disk, '300000000000')
    hf.set.slow = 0
    await sleep(300) // (The stand-in disk is looked at every tenth of a second.)
    await k.api('/llm/download', { model: fine.pick.id })
    ok(!!(await until(async () => (await row(k, fine.pick.id))?.have, 20000, 100)), 'and with room again it goes on and is checked')
    ok(!/\d+ (drain|error) listeners added/.test(k.log()), 'with nothing left listening behind it')
  } catch (e) { ok(false, `crashed: ${e.stack}`); console.log(k.log().slice(-1500)) } finally { k.stop(); hf.stop() }
}

// ---------- The page ----------
// One of Hugging Face's stand-in's, in a catalogue of its own: listed before anything is asked there.
const treeOf = async (repo) => (await fetch(`${site.url}/api/models/${repo}/tree/${'a'.repeat(40)}`)).json()
const FILE = (await treeOf(QWEN)).find((f) => /Q4_K_M/.test(f.path))
const LISTED = path.join(OUT, 'kits', 'open-models-listed.json')
fs.writeFileSync(LISTED, JSON.stringify({ models: [
  { label: 'Qwen3.5 4B', by: 'Alibaba', packager: 'unsloth', from: 'Qwen/Qwen3.5-4B', license: 'Apache-2.0', out: '2026-02-27', arch: 'llama', billions: 4.2, active: 4.2, context: 131072, cache: { per: 81920, slide: 0, window: 0 }, good: ['quick', 'coding'], repo: QWEN, rev: 'a'.repeat(40), files: [{ name: FILE.path, bytes: FILE.size, sha256: FILE.lfs.oid }] },
  { label: 'Gone 4B', by: 'Alibaba', from: 'Qwen/Gone-4B', license: 'Apache-2.0', out: '2026-02-27', arch: 'llama', billions: 4.2, active: 4.2, context: 131072, cache: { per: 81920, slide: 0, window: 0 }, good: ['writing'], repo: 'Qwen/Gone-4B-GGUF', rev: 'a'.repeat(40), files: [{ name: 'Gone-4B-Q4_K_M.gguf', bytes: 2.7e9, sha256: 'b'.repeat(64) }] },
] }))
const ui = await startKit('open-models-ui', { env: kitEnv(site, { hosted: true }) })
const fresh = await startKit('open-models-new', { env: kitEnv(site, { none: true, machine: { freeMemGB: 14 } }) })
const listed = await startKit('open-models-listed', { env: kitEnv(site, { BRIDGE_OPEN_MODELS: LISTED }) })
const full = await startKit('open-models-full', { env: kitEnv(site, { machine: { freeMemGB: 1 } }) })
const two = await startKit('open-models-two', { env: kitEnv(site, { two: true, machine: { freeMemGB: 6 } }) })
const cpu = await startKit('open-models-cpu', { env: kitEnv(site, { none: true, machine: { platform: 'win32', arch: 'x64', memGB: 17.2, cpu: 'Intel Core i5-1335U' }, BRIDGE_LLAMA_GPU: 'none' }) })
const docker = await startKit('open-models-docker', { env: kitEnv(site, { none: true, machine: { platform: 'linux', arch: 'x64', glibc: '2.36', docker: true }, BRIDGE_LLAMA_SERVER: '' }) })
const little = await startKit('open-models-little', { env: kitEnv(site, { none: true, machine: { memGB: 4.3 } }) })
const kits = [ui, fresh, listed, full, two, cpu, docker, little]
const { b, which } = await browser()
const mod = (p, id) => p.locator(`.om [data-om-model="${id}"]`)
const hit = (p, repo) => p.locator(`.om [data-om-found="${repo}"]`)
const press = (at, name) => at.getByRole('button', { name, exact: true }).first().click()
const opened = (p) => p.locator('.om [data-om-model]').first().waitFor({ timeout: 20000 })
const primaries = (p) => p.locator('.om .btn.primary:visible').count()
const flat = async (at) => (await at.innerText()).replace(/\s+/g, ' ').trim()
const openRow = async (at, touch = false) => { const x = at.locator('.om-open'); if ((await x.getAttribute('aria-expanded')) !== 'true') await (touch ? x.tap() : x.click()); await at.locator('.om-more').waitFor({ timeout: 5000 }); return at }
const count = async (p) => (await p.locator('[data-om-count]').innerText()).match(/^(\d+) of (\d+) run here$/)?.slice(1).map(Number) || []
const hunt = async (p, q) => { await p.locator('.om-search input').fill(q); await p.locator('.om-ask-hub').click(); await p.locator('.om [data-om-found], .om-hub .om-problem').first().waitFor({ timeout: 15000 }) }
const goTo = async (k, o) => { const x = await page(b, k.url, o); await x.p.locator('.rail [data-place="models"]').first().click(); await opened(x.p); return x }
try {
  for (const k of kits) await k.api('/setup', { name: 'Tester' })
  site.asked.length = 0
  site.set.slow = 0

  // A computer with none yet: the whole list at once, and one thing to press.
  {
    const { ctx, p, errors } = await goTo(fresh)
    const top = await flat(p.locator('.om .om-this'))
    ok((IS_MAC ? /^Apple M4 · 24 GB of memory/ : /\S · 24 GB of memory/).test(top) && Number(/Runs models up to about (\d+) GB well$/.exec(top)?.[1]) >= UP_TO, 'the sidebar\'s Open Models: this computer in a line', top)
    const large = await p.locator('.om tbody').evaluateAll((l) => l.filter((r) => /Runs well/.test(r.innerText)).map((r) => Number(/(?:^|\s)([\d.]+) GB(?! memory)/.exec(r.innerText)?.[1]) || 0))
    ok(large.length > 10 && Math.max(...large) <= Number(/about (\d+) GB/.exec(top)?.[1]), 'and nothing in the list runs well that\'s larger than that line says', { top, largest: Math.max(...large) })
    ok((await p.locator('.om .pane-head h2').innerText()) === 'Open Models' && (await p.locator('.om .pane-icon').count()) === 1, 'under the header every page has')
    const rec = p.locator('.om .om-row').first()
    ok((await rec.getAttribute('data-om-model')) === 'gpt-oss-20b' && (IS_MAC ? /^GPT-OSS 20B OpenAI Recommended Problem solving, coding, agents 12 GB 24 GB memory Apple silicon Runs well \d+ to \d+ words a second Download$/ : /^GPT-OSS 20B OpenAI Recommended Problem solving, coding, agents 12 GB \d+ GB memory/).test(await flat(rec)), 'the recommended one first: its maker, what it\'s good at, its size, the least it needs, how it runs here and how fast, and Download', await flat(rec))
    ok((await primaries(p)) === 1, 'and it\'s the one main button on the page')
    const seen = await p.locator('.om .om-row').evaluateAll((l) => l.filter((r) => { const x = r.getBoundingClientRect(); return x.top > 0 && x.bottom <= innerHeight }).length)
    ok(seen >= 10, 'ten or more on a screen of 1440 by 900', seen)
    const [fit, all] = await count(p)
    const rows = () => p.locator('.om [data-om-model]').count()
    ok(all === ALL.length && fit < all && fit > 20 && (await rows()) === fit, `Runs on this computer, on to start with: ${fit} of ${all}`, { fit, all, rows: await rows() })
    ok((await p.locator('.om .om-fit.no').count()) === 0, 'so nothing that doesn\'t run here is in sight')
    await shot(p, `${which}-openmodels-new`)
    await p.locator('.om-switch input').uncheck()
    const last = p.locator('.om .om-row').last()
    ok((await rows()) === all && /Needs (over )?\d+ GB/.test(await flat(last)) && !(await last.getByRole('button', { name: 'Download', exact: true }).count()), 'off: every model, those too large last, each with what it needs and nothing to download', await flat(last))
    const apart = await p.locator('.om .om-row').evaluateAll((l) => l.map((r) => [r.querySelector('.om-needs').innerText, r.querySelector('.om-here').innerText, r.innerText]).filter(([n, h]) => /^Needs/.test(h) && !/graphics|silicon/.test(h) && (/\d+/.exec(n) || [])[0] !== (/\d+/.exec(h) || [])[0]))
    ok(!apart.length, 'and what a row says it needs is what it says is missing here', apart.slice(0, 3))
    await p.locator('.om-search input').fill('qwen coder')
    const q = await p.locator('.om .om-open b').allInnerTexts()
    ok(q.length >= 3 && q.every((n) => /Qwen.*Coder/i.test(n)), 'typing filters it', q)
    await p.locator('.om-switch input').check()
    ok(/^\d+ more needs? a larger computer\. Show$/.test(await flat(p.locator('.om-said').first())), 'saying how many more need a larger computer', await flat(p.locator('.om-said').first()))
    await press(p.locator('.om-said'), 'Show')
    ok((await p.locator('.om .om-open').count()) === q.length, 'and Show shows them')
    await p.locator('.om-search input').fill('')
    await p.locator('.om-switch input').check()
    await p.locator('[data-om-filter="good"]').selectOption('coding')
    const good = await p.locator('.om .om-row .om-good').allInnerTexts()
    ok(good.length > 3 && good.every((x) => /coding/i.test(x)), 'Good at: only those good at it', good)
    await p.locator('[data-om-filter="good"]').selectOption('')
    await p.locator('[data-om-filter="sort"]').selectOption('small')
    const mb = await p.locator('.om .om-row .om-size').evaluateAll((l) => l.map((x) => { const [, n, u] = /([\d.]+) (MB|GB)/.exec(x.innerText); return u === 'GB' ? n * 1000 : Number(n) }))
    ok(mb.every((n, i) => !i || n >= mb[i - 1]), 'Smallest: by size', mb.slice(0, 6))
    await p.locator('[data-om-filter="sort"]').selectOption('best')
    // A row, opened.
    await openRow(rec)
    const facts = Object.fromEntries(await rec.locator('[data-om-fact]').evaluateAll((l) => l.map((x) => [x.dataset.omFact, x.querySelector('dd').innerText])))
    ok(/^\d+ GB/.test(facts.memory) && facts.graphics === 'Apple silicon, or a graphics card (16 GB holds all of it)' && /^12 GB, and 312 GB is free$/.test(facts.disk) && (!IS_MAC || facts.system === 'macOS 13.3 or later') && /^About 40 pages at a time$/.test(facts.reads) && facts.agents === 'Good enough to run Codex, Claude Code' && facts.licence === 'Apache-2.0' && /\.gguf$/.test(facts.file) && (await rec.locator('.om-more a').getAttribute('href')) === 'https://huggingface.co/ggml-org/gpt-oss-20b-GGUF', 'a row opens under itself: memory, graphics, disk and system it needs, how much it reads, its licence, its file and its page', facts)
    await shot(p, `${which}-openmodels-open`)
    ok(site.asked.length === 0, 'nothing asked of Hugging Face for any of it', site.asked)
    ok(!errors.length, 'no page errors', errors)
    await ctx.close()
  }

  // One from the catalogue: its checks, its progress in place, and Chat.
  {
    const { ctx, p, errors } = await goTo(listed)
    const m = p.locator('.om .om-row', { hasText: 'Qwen3.5 4B' })
    ok(/Alibaba Not tried yet/.test(await flat(m)) && site.asked.length === 0, 'one Bridge AI hasn\'t tried says so, quietly', await flat(m))
    const at = async () => p.locator('.om .om-open b').allInnerTexts()
    const before = await at()
    site.set.slow = 120
    await press(m, 'Download')
    await m.getByRole('progressbar').waitFor({ timeout: 10000 })
    ok(site.asked.some((a) => a.host === 'hub' && a.path.includes('/tree/')) && JSON.stringify(await at()) === JSON.stringify(before), 'Download checks its file with Hugging Face first, and the row stays where it was', { asked: site.asked.map((a) => a.path), before, now: await at() })
    await press(m, 'Pause')
    ok(!!(await until(async () => /Paused at \d+%/.test(await m.innerText()), 8000, 100)), 'Pause holds it there', await flat(m))
    await shot(p, `${which}-openmodels-paused`)
    site.set.slow = 0
    await press(m, 'Resume')
    ok(!!(await until(async () => (await m.getByRole('button', { name: 'Chat', exact: true }).count()) === 1, 15000, 100)), 'Resume finishes it, and then it\'s Chat', await flat(m))
    const mine = (await listed.api('/llm')).models.find((x) => x.custom)
    ok(mine?.label === 'Qwen3.5 4B' && mine.good.join() === 'quick,coding' && mine.have && (await m.count()) === 1, 'it keeps its name and what it\'s good at, and is in the list once', mine)
    await press(p.locator('.om .om-row', { hasText: 'Gone 4B' }), 'Download')
    const gone = p.locator('.om .om-row', { hasText: 'Gone 4B' }).locator('.om-problem')
    await gone.waitFor({ timeout: 10000 })
    ok(/isn't on Hugging Face any more\./.test(await gone.innerText()), 'one that has gone from Hugging Face since says so under its row', await gone.innerText())
    ok(!withoutCutOff(errors).filter((e) => !/404/.test(e)).length, 'no page errors', errors)
    await ctx.close()
  }

  const { ctx, p, errors } = await page(b, ui.url, { width: 1280 })
  await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
  await p.keyboard.press('ControlOrMeta+k')
  await p.locator('.palette input').fill('Open Models')
  await p.locator('.pal-item[data-id="a:open-models"]').click()
  await opened(p)
  const first = p.locator('.om .om-row').first()
  ok((await first.getAttribute('data-om-model')) === 'gemma-4-e2b' && /In use for Bridge AI's jobs/.test(await first.innerText()) && /Downloaded/.test(await first.innerText()) && (await primaries(p)) === 0, '⌘K opens it too; what\'s downloaded is on top, the one in use marked', await flat(first))

  // A search of Hugging Face.
  site.asked.length = 0
  await p.locator('.om-search input').fill('gguf')
  await sleep(400)
  ok(site.asked.length === 0 && /^Search Hugging Face for “gguf”$/.test(await flat(p.locator('.om-ask-hub'))), 'typing asks nothing of Hugging Face; a button under the list does', site.asked)
  await p.locator('.om-ask-hub').click()
  await hit(p, QWEN).waitFor({ timeout: 15000 })
  ok(site.asked.length > 0 && /^Qwen3\.5 4B Alibaba Not tried yet .*8 GB memory Runs well .* Download$/.test(await flat(hit(p, QWEN))) && /Left out: 1 that isn't a model to chat with\./.test(await p.locator('.om-hub').innerText()), 'what it finds comes in the same rows, with what each needs, and what was left out', await flat(hit(p, QWEN)))
  ok(/Asks you to agree first/.test(await hit(p, GATED).innerText()) && /can't run yet\./.test(await hit(p, 'nvidia/Brand-New-Kind-8B-GGUF').innerText()), 'which ones ask you to agree first, and which can\'t run yet')
  const off = await spills(p, '.om')
  ok(!off.length && (await hit(p, LONG).locator('b').first().evaluate((x) => x.textContent)).length === 80, 'a name of 80 letters stays inside the page', off)
  await openRow(hit(p, QWEN))
  ok(/Alibaba, packaged by unsloth/.test(await hit(p, QWEN).locator('[data-om-fact="by"]').innerText()) && /Apache-2\.0/.test(await hit(p, QWEN).locator('[data-om-fact="licence"]').innerText()), 'who packed it, and its licence, in the row opened')
  await press(hit(p, QWEN), 'Choose Another File')
  await hit(p, QWEN).locator('[data-om-file]').first().waitFor({ timeout: 10000 })
  ok((await hit(p, QWEN).locator('[data-om-file]').count()) === 3, 'its other files are there for whoever wants them')
  await shot(p, `${which}-openmodels-hub`)
  site.set.slow = 120
  await hit(p, QWEN).locator('.om-act').getByRole('button', { name: 'Download', exact: true }).click()
  await hit(p, QWEN).getByRole('progressbar').waitFor({ timeout: 10000 })
  await press(hit(p, QWEN), 'Pause')
  ok(!!(await until(async () => /Paused at \d+%/.test(await hit(p, QWEN).innerText()), 8000, 100)), 'Download shows how far it is, in place; Pause holds it there', await flat(hit(p, QWEN)))
  site.set.slow = 0
  await press(hit(p, QWEN), 'Resume')
  ok(!!(await until(async () => /Downloaded/.test(await hit(p, QWEN).locator('.om-size').innerText()), 15000, 100)), 'Resume finishes it')
  await p.locator('.om-search input').fill('')
  const got = (await ui.api('/llm')).models.find((m) => m.custom)
  const mine = mod(p, got.id)
  await mine.waitFor({ timeout: 10000 })
  await openRow(mine)
  await press(mine, "Use for Bridge AI's Jobs")
  ok(!!(await until(async () => /In use for/.test(await mine.innerText()) && !/In use for/.test(await mod(p, 'gemma-4-e2b').innerText()), 10000, 100)), 'it\'s in the list with the others, and Use for Bridge AI\'s Jobs makes it the one in use')
  await press(mine, `Remove ${got.label}`)
  ok(/It frees 3 MB\./.test(await mine.innerText()) && (await ui.api('/llm')).models.some((m) => m.custom), 'Remove asks first, saying what it frees')
  await press(mine.locator('.om-ask'), 'Remove')
  ok(!!(await until(async () => (await mine.count()) === 0, 10000, 100)) && !(await ui.api('/llm')).models.some((m) => m.custom), 'then takes it away')
  // Gated, with no key: what to do, its page, and where the key goes.
  await hunt(p, 'gguf')
  await press(hit(p, GATED), 'Download')
  const why = hit(p, GATED).locator('.om-problem')
  await why.waitFor({ timeout: 10000 })
  ok(/agree to their terms first/.test(await why.innerText()) && (await why.locator('a').getAttribute('href')) === `https://huggingface.co/${GATED}`, 'one that asks you to agree first says what to do, with its page to open', await why.innerText())

  // One stopped before anything came of it stays in sight, to be started again or taken off.
  site.set.slow = 120
  await press(hit(p, QWEN), 'Download')
  const lone = await until(async () => (await ui.api('/llm')).models.find((m) => m.custom && m.downloading), 10000, 60)
  await ui.api('/llm/pause', { model: lone.id })
  for (const f of fs.readdirSync(path.join(ui.data, 'models', 'llm', lone.id))) fs.rmSync(path.join(ui.data, 'models', 'llm', lone.id, f))
  site.set.slow = 0
  await p.locator('.om-search input').fill('')
  ok(!!(await until(async () => (await mod(p, lone.id).getByRole('button', { name: 'Download', exact: true }).count()) === 1, 20000, 200)), 'one from Hugging Face with nothing come of it yet stays in the list, with Download', await flat(mod(p, lone.id)).catch((e) => e.message))
  await openRow(mod(p, lone.id))
  await press(mod(p, lone.id), `Remove ${lone.label}`)
  ok(!!(await until(async () => !(await ui.api('/llm')).models.some((m) => m.custom), 10000, 100)), 'and Remove')

  // Too large: with no key, how to add one; with one, what it means first.
  await p.locator('.om-switch input').uncheck()
  const huge = mod(p, 'gpt-oss-120b')
  await openRow(huge)
  ok(/96 GB memory/.test(await flat(huge)) && (await huge.getByRole('button', { name: 'Run on Hugging Face' }).count()) === 0, 'one too large: what it needs, and with no key, nothing to press in its row', await flat(huge))
  const guess = p.locator('.om .om-row', { hasText: 'GLM 4.5 Air' })
  await openRow(guess)
  ok(!/Hugging Face Key/.test(await guess.innerText()), 'one nobody knows runs there doesn\'t offer it', await flat(guess))
  await openRow(huge)
  await press(huge, 'Add a Hugging Face Key to Run It There')
  await p.locator('.modal.settings [data-setting="providers-hosted"]').waitFor({ timeout: 10000 })
  ok(await p.locator('.modal.settings .pv-card', { hasText: 'Hugging Face' }).first().isVisible(), 'opened, how to add one, which opens Settings at it')
  const st = p.locator('.modal.settings [data-builtin-model]')
  ok((await st.count()) === 1 && /Gemma 4 E2B is in use/.test(await st.innerText()), 'Settings has one row for all this, what\'s in use', await st.innerText())
  await press(st, 'Open Models')
  await until(async () => (await p.locator('.modal.settings').count()) === 0, 5000, 100)
  ok((await p.locator('.modal.settings').count()) === 0 && (await p.locator('.om').isVisible()), 'and its button comes back to the page')
  await ui.api('/providers/huggingface', { values: { HF_TOKEN: KEY } }, 'PUT')
  await p.reload(); await opened(p)
  await p.locator('.om-switch input').uncheck()
  const there = (name) => p.locator('.om .om-row', { hasText: name }).getByRole('button', { name: 'Run on Hugging Face' }).count()
  ok(!!(await until(async () => (await there('Devstral 2 123B')) === 1, 20000, 200)) && !(await there('Llama 4 Scout')), 'one from the catalogue that Hugging Face runs has it too, and one it doesn\'t hasn\'t')
  ok(!(await there('GLM 4.5 Air')), 'nor one that\'s off to start with elsewhere (More Models)')
  await press(huge, 'Run on Hugging Face')
  const ask = huge.locator('.om-ask')
  ok(/goes to Hugging Face and the company running the model for it, and Hugging Face bills your account for each answer\./.test(await ask.innerText()) && !(await ui.api('/fleet')).agents.some((a) => a.kind === 'chat'), 'with a key: Run on Hugging Face says what leaves the computer and who bills it, before anything starts', await ask.innerText())
  await shot(p, `${which}-openmodels-hosted`)
  await press(ask, 'Not Now')
  ok((await ask.count()) === 0, 'Not Now leaves it')

  // Chat with one here.
  await press(mod(p, 'gemma-4-e2b'), 'Chat')
  const chat = await until(async () => (await ui.api('/fleet')).agents.find((a) => a.kind === 'chat'), 15000, 200)
  ok(/gemma-4-e2b/.test(JSON.stringify(chat || {})) && !!(await until(async () => (await p.locator('.om').isVisible().catch(() => false)) === false, 10000, 200)), 'Chat opens a chat with that model', chat)
  ok(!withoutCutOff(errors).length, 'no page errors', errors)
  await ctx.close()

  // A link: to what's too large as well, and to its search.
  {
    const { ctx: c2, p: p2 } = await page(b, `${ui.url}/?models=big`)
    await opened(p2)
    ok(!!(await until(async () => !(await p2.locator('.om-switch input').isChecked()) && (await p2.locator('.om .om-fit.no').count()) > 5, 8000, 100)), 'a link opens it with what needs a larger computer')
    await c2.close()
    const { ctx: c3, p: p3 } = await page(b, `${ui.url}/?models=hub`)
    await opened(p3)
    ok(!!(await until(() => p3.evaluate(() => !!document.activeElement?.closest('.om-search')), 8000, 100)), 'or at its search')
    await c3.close()
  }

  // Little memory free: said before the chat starts.
  {
    const { ctx: c3, p: p3 } = await goTo(full)
    await press(mod(p3, 'gemma-4-e2b'), 'Chat')
    const box = mod(p3, 'gemma-4-e2b').locator('.om-ask')
    ok(/about 1 GB is free now, so the computer would slow down/.test(await box.innerText()) && !(await full.api('/fleet')).agents.some((a) => a.kind === 'chat'), 'with little memory free, Chat says it would slow the computer down before it starts anything', await box.innerText())
    await press(box, 'Chat Anyway')
    ok(!!(await until(async () => (await full.api('/fleet')).agents.some((a) => a.kind === 'chat'), 15000, 200)), 'and Chat Anyway goes ahead')
    await c3.close()
  }
  // The same with a smaller one here that does fit in what's free: that one is offered first. And
  // where the big one is started all the same, or from anywhere else, the chat says it as it loads
  // and under its answer, and so does a job.
  {
    const { ctx: c4, p: p4 } = await goTo(two)
    ok((IS_MAC ? /Tight and slow 3 words a second/ : /Runs slowly 3 words a second/).test(await flat(mod(p4, 'gemma-4-26b-a4b'))), 'one measured here writing slower than people read says it\'s slow', await flat(mod(p4, 'gemma-4-26b-a4b')))
    await press(mod(p4, 'gemma-4-26b-a4b'), 'Chat')
    const box = mod(p4, 'gemma-4-26b-a4b').locator('.om-ask')
    ok(/about 6 GB is free now, so the computer would slow down\. Gemma 4 E2B, which you have too, fits in what's free\./.test(await box.innerText()) && (await box.getByRole('button').allInnerTexts()).join('|') === 'Chat with Gemma 4 E2B|Chat Anyway|Not Now', 'with a smaller one here that fits in what\'s free, that one is offered first', await box.innerText())
    await shot(p4, `${which}-openmodels-short`)
    await press(box, 'Chat with Gemma 4 E2B')
    const chatOf = async () => (await two.api('/fleet')).agents.find((a) => a.kind === 'chat')
    ok(!!(await until(async () => /gemma-4-e2b/i.test(JSON.stringify(await chatOf() || '')), 15000, 200)), 'and it\'s the one the chat starts on', await chatOf())
    const big = await two.api('/chats', { kind: 'chat', model: 'bridge:gemma-4-26b-a4b', prompt: 'Hello there' })
    const by = await until(async () => (await two.api(`/agents/${encodeURIComponent(big.paneId)}/transcript`).catch(() => null))?.messages?.find((m) => m.role === 'assistant' && m.tight), 20000, 300)
    ok(by?.tight?.smaller === 'Gemma 4 E2B' && by.by?.name, 'a chat started on the big one elsewhere says under its answer that little memory was free, and which one takes less', by)
    await two.api('/settings', { llmModel: 'gemma-4-26b-a4b' }, 'PATCH')
    await two.api('/dictation/tidy/warm?wait=1', {})
    const now = await until(async () => { const x = await two.api('/llm'); return x.short && x }, 15000, 200)
    ok(now?.short?.model === 'gemma-4-26b-a4b' && now.short.smaller?.id === 'gemma-4-e2b' && now.short.need > now.short.free, 'and a job\'s model says so while it\'s loaded', now?.short)
    await c4.close()
    // The model picker says how each is here too, in the app's language.
    const { ctx: c5, p: p5 } = await page(b, two.url, { store: { 'cc-lang': 'de' } })
    await p5.locator('[data-tour="new-agent"]:visible').first().click({ timeout: 20000 })
    await p5.locator('.home-box textarea').waitFor({ timeout: 10000 })
    await openPicker(p5, p5.locator('.home-chips .home-chip-model'))
    await pickerSide(p5, 'local')
    const rows = await until(async () => { const x = await pickerRows(p5); return x.length > 1 && x }, 8000, 100) || []
    const sub = (id) => rows.find((x) => x.id === `bridge:${id}`)?.sub || ''
    ok(sub('gemma-4-26b-a4b') === (IS_MAC ? 'Knapp' : 'Langsam') && /^(etwa \d+ bis \d+|etwa \d+|\d+) Wörter pro Sekunde/.test(sub('gemma-4-e2b')), 'in German, the model picker says each one\'s fit or speed in German', rows)
    await shot(p5, `${which}-openmodels-picker-de`)
    await c5.close()
  }
  // Where none can run (the Docker image, too little memory): why, and the list with what each needs.
  for (const [k, what, says] of [[docker, 'in the Docker image', /The Docker version of Bridge AI can't run models itself$/], [little, 'with 4 GB of memory', /Gemma 4 E2B needs 8 GB of memory; this computer has 4 GB$/]]) {
    const { ctx: c6, p: p6 } = await goTo(k)
    const top = await flat(p6.locator('.om .om-this'))
    const [fit, all] = await count(p6)
    ok(says.test(top) && fit === 0 && all === ALL.length && (await p6.locator('.om [data-om-model]').count()) === all && (await p6.locator('.om-switch input').isDisabled()) && !(await p6.locator('.om').getByRole('button', { name: 'Download', exact: true }).count()) && /\d+ GB memory/.test(await flat(p6.locator('.om .om-row').first())), `${what}: why none can run, and every model with what it needs, nothing to download`, { top, fit, all, row: await flat(p6.locator('.om .om-row').first()) })
    await shot(p6, `${which}-openmodels-none${k === little ? '-memory' : ''}`)
    await c6.close()
  }
  // No graphics card.
  {
    const { ctx: c4, p: p4 } = await goTo(cpu)
    const top = await flat(p4.locator('.om .om-this'))
    ok(/^Intel Core i5-1335U · 16 GB of memory Runs models up to about [\d.]+ GB well, on its processor$/.test(top) && (await p4.locator('.om .om-needs small').count()) === 0, 'a PC with no graphics card: small models, none that needs one', top)
    await p4.locator('[data-om-filter="good"]').selectOption('agents')
    await press(p4.locator('.om-said'), 'Show')
    ok(/GPT-OSS 20B .* 16 GB memory Graphics card Needs a graphics card$/.test(await flat(mod(p4, 'gpt-oss-20b'))), 'and what a coding agent takes, by the filter: the model, its memory and a graphics card', await flat(mod(p4, 'gpt-oss-20b')))
    await shot(p4, `${which}-openmodels-needs`)
    await c4.close()
  }

  // Chat from the phone, with the model on the computer.
  {
    const chats = async () => (await ui.api('/fleet')).agents.filter((a) => a.kind === 'chat').length
    const was = await chats()
    const { ctx: c7, p: p7, errors: e7 } = await page(b, ui.url, { phone: true })
    await tapPlace(p7, 'models')
    await opened(p7)
    await mod(p7, 'gemma-4-e2b').getByRole('button', { name: 'Chat', exact: true }).tap()
    ok(!!(await until(async () => (await chats()) === was + 1, 15000, 200)) && !!(await until(async () => !(await p7.locator('.om').isVisible().catch(() => false)) && (await p7.locator('textarea:visible').count()) > 0, 15000, 200)), 'Chat on the phone opens a chat there with the model on the computer')
    await shot(p7, `${which}-openmodels-phone-chat`)
    ok(!withoutCutOff(e7).length, 'no page errors opening it', e7)
    await c7.close()
  }

  // The phone: the paired computer's.
  {
    const { ctx: c5, p: p5, errors: e5 } = await page(b, fresh.url, { phone: true })
    await tapPlace(p5, 'models')
    await opened(p5)
    const text = await p5.locator('.om').innerText()
    ok(/Runs on your computer/.test(text) && !/this computer/i.test(text), 'the phone\'s More › Open Models is about your computer, and never calls the phone it', text.slice(0, 300))
    const tall = await p5.locator('.om .om-row').evaluateAll((l) => l.slice(0, 20).map((r) => Math.round(r.getBoundingClientRect().height)))
    ok(Math.max(...tall) <= 96, 'a row is two or three short lines', tall)
    await openRow(mod(p5, 'gpt-oss-20b'), true)
    for (const w of [390, 320]) {
      await p5.setViewportSize({ width: w, height: 844 })
      await sleep(200)
      const f = [await phoneFaults(p5, '.om'), await spills(p5, '.om')]
      ok(!Object.keys(f[0]).length && !f[1].length, `at ${w} points, a row open: nothing too small to tap, cut short or off the screen`, f)
      await shot(p5, `${which}-openmodels-phone-${w}`)
    }
    await p5.setViewportSize({ width: 390, height: 844 })
    await p5.locator('.om-search input').fill('gguf')
    await p5.locator('.om-ask-hub').tap()
    await hit(p5, LONG).waitFor({ timeout: 15000 })
    await openRow(hit(p5, LONG), true)
    const faults = [await phoneFaults(p5, '.om'), await spills(p5, '.om')]
    ok(!Object.keys(faults[0]).length && !faults[1].length, 'nor with a search\'s, and a name of 80 letters', faults)
    site.set.slow = 120
    await hit(p5, QWEN).getByRole('button', { name: 'Download', exact: true }).tap()
    ok(!!(await until(async () => (await fresh.api('/llm')).models.some((m) => m.custom && m.downloading), 10000, 100)), 'Download on the phone downloads it to the computer')
    await hit(p5, QWEN).getByRole('button', { name: /^Cancel/ }).tap()
    ok(!!(await until(async () => !(await fresh.api('/llm')).models.some((m) => m.custom), 10000, 100)), 'and Cancel there takes it away')
    site.set.slow = 0
    await shot(p5, `${which}-openmodels-phone`)
    ok(!withoutCutOff(e5).length, 'no page errors on the phone', e5)
    await c5.close()
  }
} catch (e) { ok(false, `crashed: ${e.stack}`); console.log(ui.log().slice(-1500)) } finally {
  await b.close()
  for (const k of kits) k.stop()
  site.stop()
}
process.exit(done().fail ? 1 : 0)
