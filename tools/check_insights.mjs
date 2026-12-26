// Compares the web version's insights with the Python version's. Run tools/make_checks.py first.
import fs from 'node:fs';
import { buildPayload, fillPage, shortLabel } from '../site/js/insights.js';
const read = n => JSON.parse(fs.readFileSync(new URL(`../.cache/check/${n}`, import.meta.url), 'utf8')), same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const { labels, kinds } = JSON.parse(fs.readFileSync(new URL('../huggingface/concepts.json', import.meta.url), 'utf8')); let bad = 0;
const check = (name, ok, note = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'BAD ', name, note) };

const names = read('labels.json'), wrong = labels.map((l, i) => [l, shortLabel(l), names[i]]).filter(([, a, b]) => a !== b);
check('short names', !wrong.length, `${labels.length - wrong.length} of ${labels.length} match ${JSON.stringify(wrong.slice(0, 5))}`);
const script = fs.readFileSync(new URL('../site/dashboard.js', import.meta.url), 'utf8'), atLeast = new Function(script.slice(script.indexOf('/* Chance:'), script.indexOf('/* End of chance */')) + ';return atLeast')();
const chances = read('chances.json'); check('chance formula', chances.every(([k, a, b, n, p]) => Math.abs(atLeast(k, a, b, n) - p) <= 1e-7 * p + 1e-12), `${chances.length} cases`);
const ordinary = JSON.parse(fs.readFileSync(new URL('../site/ordinary.json', import.meta.url), 'utf8'));
for (const set of ['sample', 'likes']) {
  if (!fs.existsSync(new URL(`../.cache/check/${set}.json`, import.meta.url))) continue;
  const { posts, active, want } = read(`${set}.json`), b = fs.readFileSync(new URL(`../.cache/check/${set}.f32`, import.meta.url)), x = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  const start = performance.now(), got = await buildPayload(posts, active, x, 768, labels, c => +kinds[c], { ordinary }), ms = performance.now() - start;
  check(`${set}: posts and their concepts`, same(got.posts.map(p => p.toSpliced(6, 1)), want.posts.map(p => p.toSpliced(6, 1))), `${got.posts.length} posts, ${ms.toFixed(0)} ms`);
  let agree = 0, total = 0; got.posts.forEach((p, i) => { const w = new Set(want.posts[i][6]); total += w.size; agree += p[6].filter(q => w.has(q)).length });
  check(`${set}: closest posts`, agree / total > .998, `${agree} of ${total} match`);
  check(`${set}: concepts, names and twins`, same(got.concepts.map(c => [...c.slice(0, 4), c[6]]), want.concepts.map(c => [...c.slice(0, 4), [...c[6]].sort((a, b) => a - b)])), `${got.concepts.length} concepts`);
  const odd = new Set(want.odd); check(`${set}: odd ones out`, got.odd.filter(i => odd.has(i)).length >= .95 * want.odd.length && same(got.odd.slice(0, 6), want.odd.slice(0, 6)), `${got.odd.filter(i => odd.has(i)).length} of ${want.odd.length}, first six in the same order`);
  check(`${set}: how common in ordinary posts`, same(got.ordinary, want.ordinary) && same(got.concepts.map(c => c.slice(7)), want.concepts.map(c => c.slice(7))) && got.concepts.every(c => c.length === 9), JSON.stringify(got.ordinary));
  // The maps are drawn by different UMAP programs, so compare what matters: are related concepts still neighbours?
  const at = new Map(got.concepts.map((c, i) => [c[0], i])), sets = got.concepts.map(() => new Set()); got.posts.forEach((p, i) => p[5].forEach(c => sets[c].add(i)));
  const quality = list => [0, 1, 2].map(kind => { const l = list.map((c, i) => [c, i]).filter(([c]) => c[3] === kind).sort((a, b) => sets[b[1]].size - sets[a[1]].size || a[0][0] - b[0][0]).slice(0, 500); let s = 0, base = 0, m = 0;
    const j = (a, b) => { let n = 0; for (const p of sets[a]) n += sets[b].has(p); return n / (sets[a].size + sets[b].size - n) };
    for (const [c, i] of l) { const near = l.filter(o => o[1] !== i).map(o => [Math.hypot(o[0][4] - c[4], o[0][5] - c[5]), o[1]]).sort((a, b) => a[0] - b[0]); near.slice(0, 5).forEach(o => { s += j(i, o[1]) }); near.forEach(o => { base += j(i, o[1]) }); m += near.length } return [s / (5 * l.length), base / m] });
  const a = quality(got.concepts), w = quality(want.concepts); check(`${set}: map`, a.every((q, k) => q[0] > .8 * w[k][0] && q[0] > 2 * q[1]), 'overlap with five nearest bubbles, web / Python / any two: ' + a.map((q, k) => [q[0], w[k][0], q[1]].map(v => v.toFixed(3)).join(' / ')).join(',  '));
  const again = await buildPayload(posts, active, x, 768, labels, c => +kinds[c], { ordinary }); check(`${set}: same result twice`, same(got, again));
}
{ // The start page's map is drawn from the sample, and its islands open the sample at their topic.
  const at = n => fs.readFileSync(new URL('../site/' + n, import.meta.url), 'utf8'), { concepts } = JSON.parse(at('sample.json')), isles = [...at('index.html').matchAll(/<g data-topic="(\d+)"[^>]*>(.*?)<\/g>/g)].map(([, i, g]) => [concepts[i]?.[2] ?? '', [...g.matchAll(/<text[^>]*>([^<]*)/g)].map(t => t[1]).join(' ')]);
  check('start page map matches the sample', isles.length > 10 && isles.every(([name, shown]) => name.toLowerCase().startsWith(shown.toLowerCase().replace(/s$/, ''))), `${isles.length} islands`);
}
const page = fillPage('<script id="data">/*DATA*/</script><script src="dashboard.js"></script>', { t: '</script><b>$& $1' }, "let a='$&'");
check('post text cannot break out of the page', page.split('</script>').length === 3 && page.includes("let a='$&'") && page.includes('\\u003c/script>\\u003cb>$& $1'));
process.exit(bad ? 1 : 0);
