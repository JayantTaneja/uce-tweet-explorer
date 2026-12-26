// Runs the model and works out the insights, away from the page so it stays responsive.
import { FILES, TOTAL, useLocalCopy } from './files.js';
import { buildPayload } from './insights.js';
import { Model } from './model.js';

const tell = (type, data = {}) => postMessage({ type, ...data });

onmessage = async ({ data: { posts, device, local } }) => {
  let stage = 'download';
  try {
    if (local) useLocalCopy();
    const ordinary = await fetch(new URL('../ordinary.json', import.meta.url)).then(r => { if (!r.ok) throw new Error('ordinary.json'); return r.json() });
    let loaded = 0, told = 0;
    const model = await Model.load(device, {
      progress: n => { loaded += n; if (Math.abs(loaded - told) > 1e6 || loaded === TOTAL) { told = loaded; tell('download', { loaded, total: TOTAL }) } },
      step: () => { stage = 'model'; tell('setup') },
    });
    const texts = posts.filter(p => p.readable).map(p => p.clean), start = performance.now();
    tell('read', { done: 0, total: texts.length, share: 0 });
    const { active, embeddings, cut } = await model.read(texts, (done, share) => tell('read', { done, total: texts.length, share, seconds: (performance.now() - start) / 1000 }));
    stage = 'insights'; tell('insights', { done: 0 });
    const { labels, kinds, dim } = model.info;
    const payload = await buildPayload(posts, active, embeddings, dim, labels, c => +kinds[c], { progress: done => tell('insights', { done }), comparer: x => model.comparer(x), ordinary });
    tell('done', { payload, cut });
  } catch (e) { console.error(e); tell('failed', { stage, message: String(e?.message ?? e) }) }
};
