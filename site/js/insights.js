// Turns the model's output into the data behind the dashboard.
// A port of likes_explorer/build.py: tools/check_insights.mjs compares the two.
import { UMAP } from '../vendor/umap.mjs';

const KINDS = 3, MAP_LIMIT = 500, NEIGHBOURS = 6;

/** A bubble-sized version of a concept label; the full one is always shown alongside. */
export function shortLabel(label) {
  const W = '[\\p{L}\\p{N}_]', strip = s => s.replace(/^[ ,;:-]+|[ ,;:-]+$/g, '');
  let s = label.replace(/\s*\([^)]*\)/g, '');
  s = s.replace(/,? (especially|including|often|such as|particularly)(?![\p{L}\p{N}_]).*$/u, '');
  s = s.replace(/^(?:The )?(?:word|term|name) (“[^”]+”).*$/, '$1');
  s = s.replace(/^(?:Mentions?|References?) (?:of|to) /, '');
  s = s.replace(new RegExp(`^(.{3,}?) (?:and|/) \\1[- ]?(?:related)?(?:(?<=${W})(?!${W})|(?<!${W})(?=${W})).*$`, 'iu'), '$1');
  const before = s;
  s = s.replace(new RegExp(`^(${W}+?)(?:e|ing|s)? and \\1${W}*-related .*$`, 'iu'), () => before.split(' and ')[0]);
  s = s.replace(/[- ]related (?:text|content|topics?|entities|terms|titles|references|material|discussion)(?![\p{L}\p{N}_]).*$/u, '');
  s = s.replace(/ and (?:its|their) .*$/, '');
  if (s.split(/\s+/).filter(Boolean).length <= 3) s = s.replace(new RegExp(`(?<=${W}{4}) (?:content|text|topics|terminology|references|discourse)$`, 'u'), '');
  s = strip(s.replace(new RegExp(`(${W})- and `, 'gu'), '$1 and '));
  return [...s].length >= 3 ? s[0].toUpperCase() + s.slice(1) : label;
}

const normalizeRows = (x, d) => {
  for (let i = 0; i < x.length; i += d) { let s = 0; for (let j = i; j < i + d; j++) s += x[j] * x[j]; s = s ? 1 / Math.sqrt(s) : 0; for (let j = i; j < i + d; j++) x[j] *= s }
  return x;
};
function dot(x, a, y, b, d) {
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
  for (let i = 0; i < d; i += 4) { s0 += x[a + i] * y[b + i]; s1 += x[a + i + 1] * y[b + i + 1]; s2 += x[a + i + 2] * y[b + i + 2]; s3 += x[a + i + 3] * y[b + i + 3] }
  return s0 + s1 + s2 + s3;
}

/** Each post's embedding relative to the average post, at unit length. */
function centre(x, d) {
  const mean = new Float64Array(d), out = new Float32Array(x.length), n = x.length / d;
  for (let i = 0; i < x.length; i++) mean[i % d] += x[i] / n;
  for (let i = 0; i < x.length; i++) out[i] = x[i] - mean[i % d];
  return normalizeRows(out, d);
}

/** The average post behind each of the given concepts, at unit length. */
function profiles(ids, posts, centred, d) {
  const at = new Map(ids.map((c, i) => [c, i])), out = new Float32Array(ids.length * d);
  posts.forEach((list, p) => { for (const c of list) { const i = at.get(c); if (i !== undefined) for (let j = 0; j < d; j++) out[i * d + j] += centred[p * d + j] } });
  return normalizeRows(out, d);
}

// Repeatable random numbers (mulberry32), so the same posts always draw the same map.
const seeded = a => () => { a = a + 0x6d2b79f5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 };

/** 2-D positions per kind: concepts sit near others that turn up in similar posts. */
export function layout(posts, counts, kinds, centred, d) {
  const xy = counts.map(() => [.5, .5]);
  for (let kind = 0; kind < KINDS; kind++) {
    const ids = counts.map((_, c) => c).filter(c => kinds[c] === kind).sort((a, b) => counts[b] - counts[a] || a - b).slice(0, MAP_LIMIT), random = seeded(3 + kind);
    if (ids.length < 4) { for (const c of ids) xy[c] = [random(), random()]; continue }
    const profile = profiles(ids, posts, centred, d), rows = ids.map((_, i) => profile.subarray(i * d, (i + 1) * d));
    const points = new UMAP({ nComponents: 2, nNeighbors: Math.min(12, ids.length - 1), minDist: .35, spread: 1.2, nEpochs: 500, random, distanceFn: (a, b) => Math.max(0, 1 - dot(a, 0, b, 0, d)) }).fit(rows);
    // Ranks blended with positions: keeps the neighbourhoods but wastes less of the canvas.
    for (const axis of [0, 1]) {
      const v = points.map(p => p[axis]), low = Math.min(...v), range = Math.max(1e-6, Math.max(...v) - low);
      v.map((_, i) => i).sort((a, b) => v[a] - v[b]).forEach((i, rank) => { xy[ids[i]][axis] = .5 * (v[i] - low) / range + .5 * rank / Math.max(1, v.length - 1) });
    }
  }
  return xy;
}

/**
 * Closest posts to each post, and how close the nearest one is. `compare`, where there is one, roughly scores
 * several posts against all of them at once; its shortlist is then checked exactly.
 */
export async function neighbours(x, d, progress = () => {}, compare = null) {
  const n = x.length / d, k = Math.min(NEIGHBOURS, n - 1), ids = Array.from({ length: n }, () => []), nearest = new Float32Array(n);
  if (k < 1) return { ids, nearest };
  const best = new Float32Array(n * k).fill(-2), who = new Int32Array(n * k).fill(-1);
  const offer = (p, q, s) => { // Keeps each post's k best, strongest first.
    const at = p * k; let i = at + k - 1; if (s <= best[i]) return;
    for (; i > at && best[i - 1] < s; i--) { best[i] = best[i - 1]; who[i] = who[i - 1] } best[i] = s; who[i] = q;
  };
  if (compare) {
    const AT_ONCE = 32, SHORT = 24, rough = new Float32Array(SHORT), pick = new Int32Array(SHORT);
    for (let start = 0; start < n; start += AT_ONCE) {
      const count = Math.min(AT_ONCE, n - start), all = await compare(x.slice(start * d, (start + count) * d), count);
      for (let a = start; a < start + count; a++) {
        rough.fill(-2); pick.fill(-1);
        for (let b = 0, at = (a - start) * n; b < n; b++) { const s = all[at + b]; if (s <= rough[SHORT - 1] || b === a) continue; let i = SHORT - 1; for (; i > 0 && rough[i - 1] < s; i--) { rough[i] = rough[i - 1]; pick[i] = pick[i - 1] } rough[i] = s; pick[i] = b }
        for (const b of [...pick].filter(b => b >= 0).sort((p, q) => p - q)) offer(a, b, dot(x, a * d, x, b * d, d));
      }
      progress((start + count) / n);
    }
  } else for (let a = 0, paused = performance.now(); a < n; a++) {
    for (let b = a + 1; b < n; b++) { const s = dot(x, a * d, x, b * d, d); offer(a, b, s); offer(b, a, s) }
    if (performance.now() - paused > 200) { progress(1 - ((n - a) / n) ** 2); await new Promise(r => setTimeout(r)); paused = performance.now() }
  }
  for (let p = 0; p < n; p++) { ids[p] = [...who.subarray(p * k, (p + 1) * k)].filter(q => q >= 0); nearest[p] = best[p * k] }
  return { ids, nearest };
}

/** How many posts each pair of concepts shares, as a map from a * size + b (a < b) to a count. */
function shared(posts, size, wanted = () => true) {
  const both = new Map();
  for (const list of posts) { const l = list.filter(wanted).sort((a, b) => a - b); for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) { const key = l[i] * size + l[j]; both.set(key, (both.get(key) ?? 0) + 1) } }
  return both;
}

/**
 * Everything the dashboard needs. `active` has one entry per readable post, in the order they appear in
 * `posts`: the ids of its concepts, strongest first. `embeddings` holds the same posts, d numbers each.
 * `ordinary` is ordinary.json: how often each concept appears in ordinary posts.
 */
export async function buildPayload(posts, active, embeddings, d, labels, kindOf, { sample = false, progress = () => {}, comparer = async () => null, ordinary } = {}) {
  const readable = posts.filter(p => p.readable), totals = new Map();
  for (const list of active) for (const c of list) totals.set(c, (totals.get(c) ?? 0) + 1);
  const floor = readable.length < 1000 ? 2 : 3, keep = [...totals].filter(([, n]) => n >= floor).map(([c]) => c).sort((a, b) => a - b);
  const local = new Map(keep.map((c, i) => [c, i])), kept = active.map(list => list.filter(c => local.has(c)).map(c => local.get(c)));
  const counts = keep.map(c => totals.get(c)), kinds = keep.map(c => kindOf(c)), x = normalizeRows(Float32Array.from(embeddings), d), centred = centre(x, d);
  const { ids: near, nearest } = await neighbours(x, d, progress, readable.length > 1500 ? await comparer(x) : null);
  const xy = layout(kept, counts, kinds, centred, d);

  // Concepts that light up on nearly the same posts, so lists can show just one of them.
  const twins = keep.map(() => []);
  for (const [key, both] of shared(kept, keep.length)) {
    const a = Math.floor(key / keep.length), b = key % keep.length;
    if (both / (counts[a] + counts[b] - both) >= .55) { twins[a].push(b); twins[b].push(a) }
  }
  // Two concepts that shorten to the same name keep their full labels, so they can be told apart.
  const short = keep.map(c => shortLabel(labels[c])), same = new Map();
  short.forEach((s, i) => same.set(kinds[i] + s, (same.get(kinds[i] + s) ?? 0) + 1));
  const round = v => Math.round(v * 1e4) / 1e4;
  return {
    sample, unreadable: posts.length - readable.length,
    posts: readable.map((p, i) => [p.id, p.text, p.handle, p.source, p.posted ? Math.floor(p.posted / 86400) : null, kept[i], near[i], p.liked ? Math.floor(p.liked / 86400) : null]),
    concepts: keep.map((c, i) => [c, labels[c], same.get(kinds[i] + short[i]) > 1 ? labels[c] : short[i], kinds[i], round(xy[i][0]), round(xy[i][1]), twins[i].sort((a, b) => a - b), ordinary.counts[c], +ordinary.names[c]]),
    ordinary: { posts: ordinary.posts, tried: [0, 1, 2].map(kind => ordinary.counts.reduce((n, count, c) => n + (count >= 3 && kindOf(c) === kind), 0)) }, // How many concepts of each kind can be compared.
    odd: readable.length > 20 ? readable.map((_, i) => i).sort((a, b) => nearest[a] - nearest[b] || a - b).slice(0, 40) : [],
  };
}

/** The finished dashboard as one page. `page` is dashboard.html. To save it as one file, `script` is dashboard.js and `font` the heading font as a data: address. */
export function fillPage(page, payload, script = null, font = null) {
  // Post text is untrusted: "<" is escaped so nothing in it can close the script block.
  const data = JSON.stringify(payload).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  if (script !== null) page = page.replace('<script src="dashboard.js"></script>', () => `<script>\n${script}</script>`);
  if (font !== null) page = page.replace('vendor/space-grotesk.woff2', () => font);
  return page.replace('/*DATA*/', () => data);
}
