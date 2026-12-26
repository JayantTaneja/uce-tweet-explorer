// Shuffles which posts were bookmarked, when they were liked and who wrote them, so that no pattern is real, then
// counts how often the dashboard's chance tests still report one. They aim for at most 10%. Run tools/make_checks.py first.
// It also compares ordinary posts with other ordinary posts (tools/baseline.py saves them): nothing should stand out.
// Usage: node tools/check_chance.mjs [sample|likes|public|ordinary] [seed]
import fs from 'node:fs';
import { performance } from 'node:perf_hooks';
const script = fs.readFileSync(new URL('../site/dashboard.js', import.meta.url), 'utf8'), block = script.slice(script.indexOf('/* Chance:'), script.indexOf('/* End of chance */'));
const { atLeast, standOut, contrast, drift, beyond, seeded } = new Function(block + ';return{atLeast,standOut,contrast,drift,beyond,seeded}')();
const read = n => { const u = new URL(`../.cache/check/${n}.json`, import.meta.url); return fs.existsSync(u) ? JSON.parse(fs.readFileSync(u, 'utf8')) : null };
const kinds = JSON.parse(fs.readFileSync(new URL('../huggingface/concepts.json', import.meta.url), 'utf8')).kinds, topic = [...kinds].map(k => k === '0'), only = process.argv[2], random = seeded(+(process.argv[3] ?? 9));
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] } return a };
let bad = 0;

function run(name, posts, seconds) {
  const n = posts.length, ids = new Map(); posts = posts.map(l => l.filter(c => topic[c]).map(c => { if (!ids.has(c)) ids.set(c, ids.size); return ids.get(c) }));
  const C = ids.size, all = Array.from({ length: C }, (_, i) => i), count = list => { const m = new Uint32Array(C); for (const p of list) for (const c of posts[p]) m[c]++; return m }, everyone = posts.map((_, i) => i), total = count(everyone);
  const groups = share => () => { const o = shuffle(everyone), k = Math.max(10, Math.round(share * n)), B = o.slice(0, k), A = o.slice(k); return contrast(all, count(A), A.length, count(B), B.length).length };
  // Sizes of the periods: even, or growing fast from a thin start as real archives do.
  const periods = weights => { const s = weights.reduce((a, b) => a + b, 0), sizes = weights.map(w => Math.max(8, Math.round(n * w / s))); sizes[sizes.length - 1] += n - sizes.reduce((a, b) => a + b, 0); return sizes };
  const time = sizes => () => { const o = shuffle(everyone), seen = []; let at = 0; for (const s of sizes) { seen.push(count(o.slice(at, at + s))); at += s } const floor = Math.max(8, n * .004); return standOut(drift(all.filter(c => total[c] >= floor).map(c => seen.map(m => m[c])), sizes, random).map(p => ({ p }))).length };
  const against = size => () => { const m = count(shuffle(everyone).slice(0, size)), tried = all.filter(c => total[c] > 1); return standOut(tried.filter(c => m[c] > 1).map(c => ({ p: atLeast(m[c], size, total[c], n) })), tried.length).length };
  console.log(`\n${name}: ${n} posts, ${C} topics`);
  measure({ 'colors and bookmark lists, a third bookmarked': groups(.33), 'colors and bookmark lists, hardly any bookmarked': groups(.01), 'interests over time, 8 even periods': time(periods(Array(8).fill(1))),
    'interests over time, 12 fast-growing periods': time(periods(Array.from({ length: 12 }, (_, i) => 1.6 ** i))), 'known for, accounts with 5 posts': against(5), 'often with, a topic with 20 posts': against(20) }, seconds);
}

function measure(tests, seconds) {
  for (const [what, once] of Object.entries(tests)) {
    let runs = 0, any = 0, sum = 0; for (const start = performance.now(); performance.now() - start < seconds * 1000 && runs < 1000; runs++) { const k = once(); any += k > 0; sum += k }
    // Allows for the luck of this many runs: three standard errors above 10%.
    const share = any / runs, ok = share <= .1 + 3 * Math.sqrt(.09 / runs); bad += !ok; console.log(`${ok ? 'ok  ' : 'BAD '} ${what}: something in ${(100 * share).toFixed(1)}% of ${runs} shuffles, ${(sum / runs).toFixed(2)} on average`);
  }
}
for (const name of ['sample', 'likes', 'public']) { const d = read(name); if (d && (!only || only === name)) run(name, d.active ?? d.exact, name === 'public' ? 8 : 4) }
{ const d = read('ordinary'); if (d && (!only || only === 'ordinary')) {
  const posts = d.active, total = new Uint32Array(kinds.length); for (const l of posts) for (const c of l) total[c]++;
  const some = (kind, size) => () => { const n = new Uint32Array(kinds.length), taken = new Set(); while (taken.size < size) taken.add(Math.floor(random() * posts.length));
    for (const p of taken) for (const c of posts[p]) n[c]++;
    const list = []; for (let c = 0; c < n.length; c++) if (n[c] && kinds[c] === kind) list.push({ i: c, n: n[c], usual: total[c] - n[c] });
    let tried = 0; for (let c = 0; c < n.length; c++) tried += kinds[c] === kind && total[c] - n[c] >= 3;
    return beyond(list, size, posts.length - size, tried).length };
  console.log(`\nordinary: ${posts.length} posts`);
  measure({ 'topics that set you apart, 50 posts': some('0', 50), 'topics that set you apart, 300 posts': some('0', 300), 'topics that set you apart, 3,000 posts': some('0', 3000), 'how posts are written, 300 posts': some('2', 300), 'how posts are written, 3,000 posts': some('2', 3000) }, 5);
} }
process.exit(bad ? 1 : 0);
