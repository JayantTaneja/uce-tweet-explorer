// Draws the map on the start page from the sample's own topics, and puts it in site/index.html.
// Run it after a new site/sample.json: node tools/draw_hero.mjs
import fs from 'node:fs';
const at = p => new URL('../site/' + p, import.meta.url), D = JSON.parse(fs.readFileSync(at('sample.json'), 'utf8')), script = fs.readFileSync(at('dashboard.js'), 'utf8');
const between = (a, b) => script.slice(script.indexOf(a), script.indexOf(b, script.indexOf(a)));
const { beyond } = new Function(between('/* Chance:', '/* End of chance */') + ';return{beyond}')(), { VAGUE, part } = new Function(between('const VAGUE=', '// The whole name if it fits') + ';return{VAGUE,part}')();
const W = 800, H = 700, EDGE = 26, MOST = 22, SMALLEST = 19, count = new Uint32Array(D.concepts.length); D.posts.forEach(p => p[5].forEach(c => count[c]++));
const all = D.concepts.map((c, i) => ({ i, cid: c[0], name: c[2] + (c[8] === 2 ? 's' : ''), kind: c[3], x: c[4], y: c[5], twins: c[6], usual: c[7], n: count[i] })).filter(c => c.kind === 0);
const hot = new Set(beyond(all, D.posts.length, D.ordinary.posts, D.ordinary.tried[0]).map(c => c.i));

// Two lines if one would be small. Letters are about 0.56 of the size wide on average.
const long = l => Math.max(...l.map(t => t.length)), lines = name => { const w = name.split(' '); let best = [name]; for (let i = 1; i < w.length; i++) { const l = [w.slice(0, i).join(' '), w.slice(i).join(' ')]; if (long(l) < long(best)) best = l } return best };
const fit = n => Math.min(34, Math.round(n.r * 1.8 / (long(lines(n.name)) * .56)));

// The most common topics that have a short, clear name of their own, leaving out names too long for their island.
all.sort((a, b) => b.n - a.n || a.cid - b.cid);
const skip = new Set(); let list;
for (let small = true; small;) {
  const used = new Set(); list = [];
  for (const c of all) {
    const name = part(c.name), key = name.toLowerCase().replace(/s$/, '');
    if (list.length === MOST || skip.has(c.i) || VAGUE.test(name + ' ') || name.length > 24 || used.has(key) || list.some(o => c.twins.includes(o.i))) continue;
    used.add(key); list.push({ ...c, name });
  }
  const k = Math.sqrt(.5 * W * H / Math.PI / list.reduce((s, c) => s + c.n, 0)); small = false;
  for (const c of list) { c.r = Math.max(38, Math.min(96, k * Math.sqrt(c.n))); if (fit(c) < SMALLEST) { skip.add(c.i); small = true } }
}
const xs = list.map(c => c.x), ys = list.map(c => c.y), span = (v, l) => (v - Math.min(...l)) / (Math.max(...l) - Math.min(...l));
const N = list.map(c => { const ax = EDGE + c.r + span(c.x, xs) * (W - 2 * c.r - 2 * EDGE), ay = EDGE + c.r + span(c.y, ys) * (H - 2 * c.r - 2 * EDGE); return { ...c, ax, ay, x: ax, y: ay } });
for (let it = 0; it < 500; it++) {
  for (const n of N) { n.x += (n.ax - n.x) * .03 * (1 - it / 500); n.y += (n.ay - n.y) * .03 * (1 - it / 500) }
  for (let i = 0; i < N.length; i++) for (let j = i + 1; j < N.length; j++) { const a = N[i], b = N[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, need = (a.r + b.r) * 1.02; if (d < need) { const m = (need - d) / d, w = b.r / (a.r + b.r); a.x -= dx * m * w; a.y -= dy * m * w; b.x += dx * m * (1 - w); b.y += dy * m * (1 - w) } }
  for (const n of N) { n.x = Math.max(n.r + EDGE, Math.min(W - n.r - EDGE, n.x)); n.y = Math.max(n.r + EDGE, Math.min(H - n.r - EDGE, n.y)) }
}
const coast = (n, out = 0) => { let d = ''; for (let i = 0; i < 40; i++) { const a = i / 20 * Math.PI, s = n.cid, r = (n.r + out) * (1 + .04 * Math.sin(3 * a + s) + .028 * Math.sin(5 * a + s * 2.3) + .016 * Math.sin(9 * a + s * .7)); d += (i ? 'L' : 'M') + Math.round(n.x + r * Math.cos(a)) + ' ' + Math.round(n.y + r * Math.sin(a)) } return d + 'Z' };
const safe = t => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
let svg = `<svg class="isles" viewBox="0 0 ${W} ${H}" role="img" aria-label="The sample’s map: topics such as ${N.slice(0, 3).map(n => n.name.toLowerCase()).join(', ')} drawn as islands"><path class="s1" d="${N.map(n => coast(n, 26)).join('')}"/><path class="s2" d="${N.map(n => coast(n, 12)).join('')}"/>`;
N.forEach((n, order) => { const l = lines(n.name), size = fit(n); svg += `<g data-topic="${n.i}" style="--n:${order}"${hot.has(n.i) ? ' class="hot"' : ''}><path d="${coast(n)}"/>${l.map((t, i) => `<text x="${Math.round(n.x)}" y="${Math.round(n.y + (i - (l.length - 1) / 2) * size * 1.12 + size * .35)}" font-size="${size}">${safe(t)}</text>`).join('')}</g>` });
svg += '</svg>';
const page = fs.readFileSync(at('index.html'), 'utf8'), next = page.replace(/<svg class="isles"[\s\S]*?<\/svg>/, () => svg); if (!page.includes('<svg class="isles"')) throw new Error('No map in index.html to replace');
fs.writeFileSync(at('index.html'), next);
console.log(N.length, 'topics,', N.filter(n => hot.has(n.i)).length, 'coral,', svg.length, 'characters:', N.map(n => n.name).join(', '));
