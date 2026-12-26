// UCE Gemma in the browser, through ONNX Runtime: text in, each post's concepts and its embedding out.
import { Tokenizer } from '../vendor/tokenizers.min.mjs';
import { download } from './download.js';
import { FILES } from './files.js';

const PROMPT = 'title: none | text: ';
const MAX_TOKENS = 2048; // About 8,000 characters. The original allows more, but memory use grows with the square.
const BATCH = { webgpu: { posts: 16, tokens: 2048 }, wasm: { posts: 4, tokens: 512 } };

const SHADER = /* wgsl */`
struct Size { posts: u32, others: u32, words: u32, unused: u32 }
@group(0) @binding(0) var<uniform> size: Size;
@group(0) @binding(1) var<storage, read> others: array<u32>;
@group(0) @binding(2) var<storage, read> scale: array<f32>;
@group(0) @binding(3) var<storage, read> posts: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> result: array<f32>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  let c = id.x; let p = id.y;
  if (c >= size.others || p >= size.posts) { return; }
  var sum = 0.0;
  for (var i = 0u; i < size.words; i++) { sum += dot(unpack4x8snorm(others[c * size.words + i]), posts[p * size.words + i]); }
  result[p * size.others + c] = sum * 127.0 * scale[c];
}`;

/** Compares embeddings with all n posts' embeddings, kept as 8-bit numbers on the graphics chip. */
class Comparer {
  static async create(x, d) {
    const self = new Comparer(), n = x.length / d, rows = new Int8Array(x.length), scale = new Float32Array(n), S = GPUBufferUsage.STORAGE;
    for (let p = 0; p < n; p++) { let m = 1e-12; for (let i = p * d; i < (p + 1) * d; i++) m = Math.max(m, Math.abs(x[i])); scale[p] = m / 127; for (let i = p * d; i < (p + 1) * d; i++) rows[i] = Math.round(x[i] / scale[p]) }
    const v = await (await navigator.gpu.requestAdapter()).requestDevice(); Object.assign(self, { n, d, device: v });
    self.fixed = [self.buffer(rows, S), self.buffer(scale, S)];
    self.pipeline = await v.createComputePipelineAsync({ layout: 'auto', compute: { module: v.createShaderModule({ code: SHADER }), entryPoint: 'main' } });
    return self;
  }
  buffer(data, usage) { const b = this.device.createBuffer({ size: Math.ceil(data.byteLength / 4) * 4, usage: usage | GPUBufferUsage.COPY_DST }); this.device.queue.writeBuffer(b, 0, data.buffer, data.byteOffset, data.byteLength); return b }
  async compare(x, posts) {
    const { n, d, device: v } = this, bytes = n * posts * 4, U = GPUBufferUsage, out = v.createBuffer({ size: bytes, usage: U.STORAGE | U.COPY_SRC }), read = v.createBuffer({ size: bytes, usage: U.MAP_READ | U.COPY_DST });
    const input = this.buffer(x, U.STORAGE), size = this.buffer(new Uint32Array([posts, n, d / 4, 0]), U.UNIFORM), enc = v.createCommandEncoder(), pass = enc.beginComputePass();
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, v.createBindGroup({ layout: this.pipeline.getBindGroupLayout(0), entries: [size, ...this.fixed, input, out].map((buffer, binding) => ({ binding, resource: { buffer } })) }));
    pass.dispatchWorkgroups(Math.ceil(n / 64), posts); pass.end(); enc.copyBufferToBuffer(out, 0, read, 0, bytes); v.queue.submit([enc.finish()]);
    await read.mapAsync(GPUMapMode.READ); const result = new Float32Array(read.getMappedRange().slice(0));
    for (const b of [out, read, input, size]) b.destroy();
    return result;
  }
}

export class Model {
  /** `device` is 'webgpu' or 'wasm' (the processor). `progress` hears about bytes, `step` about what comes next. */
  static async load(device, { progress, step } = {}) {
    const self = new Model(), get = name => download(FILES[name], progress), text = b => JSON.parse(new TextDecoder().decode(b));
    // The engine that runs on the GPU can't run the 8-bit model on the processor, so each has its own.
    const engine = import(device === 'webgpu' ? '../vendor/ort/ort.webgpu.bundle.min.mjs' : '../vendor/ort/ort.wasm.bundle.min.mjs');
    let files = {}; for (const name of ['names', 'tokenizerConfig', 'graph', 'tokenizer', 'weights']) files[name] = await get(name);
    step?.('setup');
    const ort = self.ort = await engine; ort.env.logLevel = 'error'; ort.env.wasm.numThreads = 1; ort.env.wasm.wasmPaths = new URL('../vendor/ort/', import.meta.url).href;
    self.device = device; self.info = text(files.names); self.tokenizer = new Tokenizer(text(files.tokenizer), text(files.tokenizerConfig));
    self.session = await ort.InferenceSession.create(files.graph, { executionProviders: [device], externalData: [{ path: 'model_quantized.onnx_data', data: files.weights }] });
    files = null;
    await self.encode([self.tokens('warm up')]);
    return self;
  }
  tokens(text) { return this.tokenizer.encode(PROMPT + text).ids }
  /** For up to one batch of token lists: each one's active concepts, strongest first, and the unit-length embeddings, one after another in a single array. */
  async encode(lists) {
    const { Tensor } = this.ort, { concepts: n, dim: d, top_k, cutoff } = this.info, long = Math.max(...lists.map(l => l.length)), shape = [lists.length, long], ids = new BigInt64Array(lists.length * long), mask = new BigInt64Array(ids.length);
    lists.forEach((l, p) => l.forEach((t, i) => { ids[p * long + i] = BigInt(t); mask[p * long + i] = 1n }));
    const { logits, sentence_embedding } = await this.session.run({ input_ids: new Tensor('int64', ids, shape), attention_mask: new Tensor('int64', mask, shape) });
    const x = Float32Array.from(sentence_embedding.data), all = logits.data, least = Math.log(cutoff / (1 - cutoff));
    const active = lists.map((_, p) => {
      if (!Number.isFinite(all[p * n]) || !(Math.abs(x.subarray(p * d, (p + 1) * d).reduce((s, v) => s + v * v, 0) - 1) < .01)) throw new Error('The model returned unusable numbers.');
      const row = all.subarray(p * n, (p + 1) * n), on = []; for (let c = 0; c < n; c++) if (row[c] > least) on.push(c);
      return on.sort((a, b) => row[b] - row[a] || a - b).slice(0, top_k);
    });
    logits.dispose(); sentence_embedding.dispose();
    return { active, x };
  }
  /** On the graphics chip, a quick way to compare posts with all of these embeddings; else nothing. */
  async comparer(x) {
    if (this.device !== 'webgpu') return null;
    const all = await Comparer.create(x, this.info.dim); return (some, posts) => all.compare(some, posts);
  }
  /** Reads every text, telling `progress` how many are done and what share of all the words that was. Returns each one's concepts and embedding, and how many were too long to read whole. */
  async read(texts, progress = () => {}) {
    const d = this.info.dim, limit = BATCH[this.device], active = new Array(texts.length), embeddings = new Float32Array(texts.length * d); let cut = 0, done = 0;
    const lists = texts.map(t => { const l = this.tokens(t); if (l.length > MAX_TOKENS) cut++; return l.slice(0, MAX_TOKENS) });
    // Similar lengths together means little padding. Longest first: if memory is short, it fails at once.
    const order = texts.map((_, i) => i).sort((a, b) => lists[b].length - lists[a].length);
    const all = lists.reduce((n, l) => n + l.length, 0); let read = 0;
    while (done < order.length) {
      const batch = order.slice(done, done + Math.max(1, Math.min(limit.posts, Math.floor(limit.tokens / lists[order[done]].length))));
      const { active: found, x } = await this.encode(batch.map(i => lists[i]));
      batch.forEach((i, k) => { active[i] = found[k]; embeddings.set(x.subarray(k * d, (k + 1) * d), i * d) });
      done += batch.length; read += batch.reduce((n, i) => n + lists[i].length, 0); progress(done, read / all);
    }
    return { active, embeddings, cut };
  }
}
