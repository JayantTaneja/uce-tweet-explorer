// Helpers for driving the page in a check: hand it files, press the buttons, collect the result.
const $ = id => document.getElementById(id), sleep = ms => new Promise(r => setTimeout(r, ms));
export const steps = [];
setInterval(() => { const s = $('busy').hidden ? '' : `${$('doing').textContent} | ${$('left').textContent}`; if (s && s !== steps.at(-1)?.[1]) steps.push([Math.round(performance.now()), s]) }, 50);
export async function give(...names) {
  const dt = new DataTransfer(); for (const n of names) dt.items.add(typeof n === 'string' ? new File([await fetch('/answers/' + n).then(r => r.blob())], n.split('/').pop()) : n);
  $('file').files = dt.files; $('file').dispatchEvent(new Event('change'));
  for (let i = 0; i < 100 && $('ready').hidden && $('problem').hidden; i++) await sleep(50);
  return { found: $('found').textContent, detail: $('detail').textContent, plan: $('plan').textContent, choices: $('howmany').hidden ? null : [...$('limit').options].map(o => o.text), problem: $('problem').hidden ? null : $('what').textContent };
}
export async function go(limit = 55000) {
  const t = performance.now(); steps.length = 0; if ($('busy').hidden) $('go').click();
  while ($('result').hidden && $('problem').hidden && performance.now() - t < limit) await sleep(100);
  const at = steps.reduce((o, [ms, s]) => { const k = s.split(' | ')[0]; (o[k] ??= [ms, ms])[1] = ms; return o }, {});
  return { seconds: +((performance.now() - t) / 1000).toFixed(1), done: !$('result').hidden, problem: $('problem').hidden ? null : $('what').textContent, stages: Object.fromEntries(Object.entries(at).map(([k, [a, b]]) => [k, +((b - a) / 1000).toFixed(1)])), last: steps.at(-1)?.[1] };
}
/** Compares the finished dashboard with the Python version's for the same posts. */
export async function compare(name) {
  const got = JSON.parse($('view').contentDocument.getElementById('data').textContent), { want, active } = await fetch(`/answers/${name}.json`).then(r => r.json());
  const tags = d => d.posts.map(p => new Set(p[5].map(c => d.concepts[c][0]))), a = tags(got), b = tags(want), n = d => { const m = new Map(); tags(d).forEach(s => s.forEach(c => m.set(c, (m.get(c) ?? 0) + 1))); return m };
  let both = 0, had = 0, has = 0; b.forEach((s, i) => { had += s.size; has += a[i].size; for (const c of s) both += a[i].has(c) });
  const x = n(got), y = n(want), top = l => l.concepts.map((c, i) => [c[1], l === got ? x.get(c[0]) : y.get(c[0]), c[3]]).filter(c => c[2] === 0).sort((p, q) => q[1] - p[1]).slice(0, 8).map(c => c.slice(0, 2).join(' '));
  return { posts: [got.posts.length, want.posts.length], sameOrder: got.posts.every((p, i) => p[0] === want.posts[i][0]), kept: +(both / had).toFixed(4), added: +((has - both) / has).toFixed(4), biggestCountChange: Math.max(...[...new Set([...x.keys(), ...y.keys()])].map(c => Math.abs((x.get(c) ?? 0) - (y.get(c) ?? 0)))), concepts: [got.concepts.length, want.concepts.length], web: top(got), python: top(want), standOut: $('view').contentDocument.querySelectorAll('.isle.hot').length };
}
