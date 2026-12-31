// A natural voice of a few hundred kilobytes, made up here, for checking that Phonon's own program (phonon-tts,
// server/tts-worker.js) runs and makes a sound where the real one, a 72 MB download, isn't: in the app just built
// (scripts/smoke.js), and in the tests (test/suites/voice-human.mjs). The same kinds of files, with every part the real
// one has (its transformer in 8 bits, its decoder in 16), each a fraction of the size and filled with small numbers from a
// fixed row, so what it says is a hum, the same each time, and no words.
//   writeTinyVoice(dir): model.q8.gguf, tokenizer.json, config.json and tiny.safetensors in dir; the voice's name is 'tiny'.
import fs from 'node:fs'
import path from 'node:path'

const D = 64 // how wide it is (the real one: 512)
const FF = 128
const LATENT = 32
const FILTERS = 8
const WORDS = ['\u0000<unk>', '\u0000<s>', '\u0000</s>', '\u0000<pad>', '\u2581', ...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ.,?!\'']

const CONFIG = {
  languages: ['en'],
  flow_lm: { d_model: D, num_heads: 2, num_layers: 1, dim_feedforward: FF, max_period: 10000, n_bins: WORDS.length, lut_dim: D, flow_dim: D, flow_depth: 1, ldim: LATENT, time_rms_norm: 'rms', gelu: 'erf' },
  mimi: { channels: 1, sample_rate: 24000, frame_rate: 12.5, dimension: D, quantizer_dimension: LATENT, quantizer_output_dimension: D, n_filters: FILTERS, n_residual_layers: 1, ratios: [6, 5, 4], kernel_size: 7, last_kernel_size: 3, residual_kernel_size: 3, dilation_base: 2, compress: 2, transformer_d_model: D, transformer_num_heads: 2, transformer_num_layers: 1, transformer_layer_scale: 0.01, transformer_context: 250, transformer_max_period: 10000, transformer_dim_feedforward: FF, gelu: 'erf' },
  temp: 0.8, lsd_decode_steps: 1, eos_threshold: 4, model_id: { sig: 'tiny', epoch: 1, mimi_sig: 'tiny', mimi_epoch: 1 }, weights_name: 'model.safetensors', tokenizer_name: 'tokenizer.model',
  conditioners: [
    { type: 'lut', lut: { n_bins: 31, dim: 16, tokenizer: 'noop', possible_values: ['0', '1', '2'] }, name: 'num_speakers' },
    { type: 'continuous', continuous: { scale_factor: 1000, dim: 128, max_period: 10000 }, name: 'duration_delta' },
  ],
  fuser: { cross_attention_pos_emb: false, cross_attention_pos_emb_scale: 1, sum: ['num_speakers', 'duration_delta'], streaming_sum: [], prepend: ['transcript_in_segment', 'speaker_wavs'], cross: [], pad_prepend: false },
}

// Every part of it: [name, its shape (the fastest first), 8 bits?, what's in it (null: small numbers)].
function parts() {
  const out = []
  const add = (name, shape, { q8 = false, fill = null } = {}) => out.push({ name, shape, q8, fill })
  const one = { fill: 1 }, none = { fill: 0 }
  const transformer = (at, layers, scale) => {
    for (let i = 0; i < layers; i++) {
      const p = `${at}.transformer.layers.${i}`
      const w = { q8: !scale }
      add(`${p}.linear1.weight`, [D, FF], w); add(`${p}.linear2.weight`, [FF, D], w)
      for (const n of ['norm1', 'norm2']) { add(`${p}.${n}.weight`, [D], one); add(`${p}.${n}.bias`, [D], none) }
      add(`${p}.self_attn.in_proj.weight`, [D, 3 * D], w); add(`${p}.self_attn.out_proj.weight`, [D, D], w)
      if (scale) for (const n of ['layer_scale_1', 'layer_scale_2']) add(`${p}.${n}.scale`, [D], { fill: 0.01 })
    }
  }
  const c = 'flow_lm.condition_provider.conditioners'
  add('flow_lm.bos_emb', [LATENT]); add('flow_lm.emb_mean', [LATENT], none); add('flow_lm.emb_std', [LATENT], one)
  add(`${c}.duration_delta.learnt_padding`, [D, 1, 1]); add(`${c}.duration_delta.output_proj.weight`, [128, D])
  add(`${c}.num_speakers.embed.weight`, [16, 32]); add(`${c}.num_speakers.learnt_padding`, [D, 1, 1]); add(`${c}.num_speakers.output_proj.weight`, [16, D])
  add(`${c}.speaker_wavs.learnt_padding`, [D, 1, 1]); add(`${c}.speaker_wavs.output_proj.weight`, [D, D])
  add(`${c}.transcript_in_segment.embed.weight`, [D, WORDS.length + 1]); add(`${c}.transcript_in_segment.learnt_padding`, [D, 1, 1])
  for (const [i, a, b] of [[0, 2, 32], [3, 32, 32], [6, 32, 32], [9, 32, 1]]) { add(`flow_lm.flow.w_s_t.${i}.weight`, [a, b]); add(`flow_lm.flow.w_s_t.${i}.bias`, [b]) }
  const f = 'flow_lm.flow_net'
  const linear = (n, a, b) => { add(`${f}.${n}.weight`, [a, b]); add(`${f}.${n}.bias`, [b]) }
  linear('cond_embed', D, D); linear('input_proj', LATENT, D); linear('final_layer.adaLN_modulation.1', D, 2 * D); linear('final_layer.linear', D, LATENT)
  linear('res_blocks.0.adaLN_modulation.1', D, 3 * D); linear('res_blocks.0.mlp.0', D, D); linear('res_blocks.0.mlp.2', D, D)
  add(`${f}.res_blocks.0.in_ln.weight`, [D], one); add(`${f}.res_blocks.0.in_ln.bias`, [D], none)
  for (const k of [0, 1]) { add(`${f}.time_embed.${k}.freqs`, [128], one); linear(`time_embed.${k}.mlp.0`, 256, D); linear(`time_embed.${k}.mlp.2`, D, D); add(`${f}.time_embed.${k}.mlp.3.alpha`, [D], one) }
  add('flow_lm.input_linear.weight', [LATENT, D])
  add('flow_lm.out_eos.weight', [D, 1], none); add('flow_lm.out_eos.bias', [1], { fill: -100 }) // (it never says it's done, so it goes on as long as the words may take)
  add('flow_lm.out_norm.weight', [D], one); add('flow_lm.out_norm.bias', [D], none)
  transformer('flow_lm', 1, false)
  const conv = (n, k, a, b) => { add(`mimi.decoder.model.${n}.weight`, [k, a, b], { fill: 'loud' }); add(`mimi.decoder.model.${n}.bias`, [/convtr/.test(n) ? a : b]) }
  conv('0.conv', 7, D, FILTERS * 8)
  for (const [i, ratio] of [6, 5, 4].entries()) {
    const wide = FILTERS * 8 / 2 ** i
    conv(`${2 + 3 * i}.convtr`, 2 * ratio, wide / 2, wide)
    conv(`${3 + 3 * i}.block.1.conv`, 3, wide / 2, wide / 4); conv(`${3 + 3 * i}.block.3.conv`, 1, wide / 4, wide / 2)
  }
  conv('11.conv', 3, FILTERS, 1)
  transformer('mimi.decoder_transformer', 1, true)
  add('mimi.quantizer.output_proj.weight', [1, LATENT, D], { fill: 'loud' })
  add('mimi.upsample.convtr.convtr.weight', [32, 1, D], { fill: 'loud' })
  return out.sort((a, b) => (a.name < b.name ? -1 : 1))
}

// Numbers that look like chance and are the same each time, from -1 to 1.
function row() { let x = 0x2f6e2b1; return () => { x = (Math.imul(x, 1103515245) + 12345) >>> 0; return (x >>> 8) / 0x7fffff - 1 } }
const half = (v) => { const f = new Float32Array([v]); return new Uint32Array(f.buffer)[0] >>> 16 } // (bfloat16: a float's first half)

function gguf() {
  const next = row()
  const text = (s) => { const b = Buffer.from(s); const n = Buffer.alloc(8); n.writeBigUInt64LE(BigInt(b.length)); return Buffer.concat([n, b]) }
  const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v); return b }
  const u64 = (v) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(v)); return b }
  const all = parts()
  const head = [Buffer.from('GGUF'), u32(3), u64(all.length), u64(0)]
  const data = []
  let at = 0
  for (const { name, shape, q8, fill } of all) {
    const n = shape.reduce((a, b) => a * b, 1)
    let b
    if (q8) {
      // (Blocks of 32: what one step is worth, as a half float, then each in 8 bits. 0x1400: a thousandth.)
      b = Buffer.alloc(n / 32 * 34)
      for (let i = 0; i < n / 32; i++) { b.writeUInt16LE(0x1400, i * 34); for (let j = 0; j < 32; j++) b.writeInt8(Math.round(next() * 127), i * 34 + 2 + j) }
    } else {
      b = Buffer.alloc(n * 2)
      for (let i = 0; i < n; i++) b.writeUInt16LE(half(typeof fill === 'number' ? fill : next() * (fill === 'loud' ? 0.2 : 0.1)), i * 2)
    }
    head.push(text(name), u32(shape.length), ...shape.map(u64), u32(q8 ? 8 : 30), u64(at))
    const pad = Buffer.alloc((32 - b.length % 32) % 32)
    data.push(b, pad)
    at += b.length + pad.length
  }
  const h = Buffer.concat(head)
  return Buffer.concat([h, Buffer.alloc((32 - h.length % 32) % 32), ...data])
}

export function writeTinyVoice(dir) {
  fs.mkdirSync(dir, { recursive: true })
  const put = (name, b) => fs.writeFileSync(path.join(dir, name), b)
  put('model.q8.gguf', gguf())
  put('config.json', JSON.stringify(CONFIG))
  put('tokenizer.json', JSON.stringify({
    version: '1.0', truncation: null, padding: null,
    added_tokens: WORDS.slice(0, 4).map((content, id) => ({ id, content, single_word: false, lstrip: false, rstrip: false, normalized: false, special: true })),
    normalizer: null, pre_tokenizer: { type: 'Metaspace', replacement: '\u2581', prepend_scheme: 'always', split: false }, post_processor: null, decoder: null,
    model: { type: 'Unigram', unk_id: 0, vocab: WORDS.map((w, i) => [w, i < 4 ? 0 : -3]), byte_fallback: false },
  }))
  // A voice: how someone sounds, as the model is told it before the words.
  const next = row()
  const x = Buffer.alloc(D * 10 * 4)
  for (let i = 0; i < D * 10; i++) x.writeFloatLE(next(), i * 4)
  const head = Buffer.from(JSON.stringify({ speaker_wavs: { dtype: 'F32', shape: [1, D, 10], data_offsets: [0, x.length] } }).padEnd(128))
  const n = Buffer.alloc(8)
  n.writeBigUInt64LE(BigInt(head.length))
  put('tiny.safetensors', Buffer.concat([n, head, x]))
  return 'tiny'
}
