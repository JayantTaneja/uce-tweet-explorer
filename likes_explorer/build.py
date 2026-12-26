"""Work out the insights that need the model's output, and write one self-contained dashboard file."""
import base64
import csv
import json
import re
from collections import Counter
from pathlib import Path

import numpy as np
from scipy import sparse

KINDS = ('semantic', 'lexical', 'language_structure')
MAP_LIMIT = 500        # Concepts per kind that get a place on the map.
NEIGHBOURS = 6
ORDINARY = Path(__file__).resolve().parents[1] / 'site/ordinary.json'  # How often each concept appears in ordinary posts.


def load_concepts(model_dir):
    with open(model_dir / 'labels.csv', encoding='utf-8', newline='') as f:
        rows = list(csv.DictReader(f))
    return [r['label'] for r in rows], [KINDS.index(r['category']) for r in rows]


def short_label(label):
    """A bubble-sized version of a concept label; the full one is always shown alongside."""
    s = re.sub(r'\s*\([^)]*\)', '', label)
    s = re.sub(r',? (especially|including|often|such as|particularly)\b.*$', '', s)
    s = re.sub(r'^(?:The )?(?:word|term|name) (“[^”]+”).*$', r'\1', s)
    s = re.sub(r'^(?:Mentions?|References?) (?:of|to) ', '', s)
    s = re.sub(r'^(.{3,}?) (?:and|/) \1[- ]?(?:related)?\b.*$', r'\1', s, flags=re.I)
    s = re.sub(r'^(\w+?)(?:e|ing|s)? and \1\w*-related .*$', lambda m: s.split(' and ')[0], s, flags=re.I)
    s = re.sub(r'[- ]related (?:text|content|topics?|entities|terms|titles|references|material|discussion)\b.*$', '', s)
    s = re.sub(r' and (?:its|their) .*$', '', s)
    s = re.sub(r'(?<=\w{4}) (?:content|text|topics|terminology|references|discourse)$', '', s) if len(s.split()) <= 3 else s
    s = re.sub(r'(\w)- and ', r'\1 and ', s).strip(' ,;:-')
    return (s[0].upper() + s[1:]) if len(s) >= 3 else label


def _layout(active, embeddings, kind_of):
    """2-D positions per kind: concepts sit near others that turn up in similar posts."""
    import warnings
    import umap
    warnings.filterwarnings('ignore', module='umap')
    from sklearn.preprocessing import normalize
    n = active.shape[1]
    xy = np.full((n, 2), .5, dtype=np.float32)
    counts = np.asarray(active.sum(0)).ravel()
    centred = normalize(embeddings - embeddings.mean(0))
    for kind in range(len(KINDS)):
        ids = np.flatnonzero(kind_of == kind)
        ids = ids[np.argsort(-counts[ids], kind='stable')][:MAP_LIMIT]
        if len(ids) < 4:
            xy[ids] = np.random.default_rng(0).random((len(ids), 2))
            continue
        # The average post behind each concept: unlike raw co-occurrence, this still
        # separates concepts well when there are only a few hundred posts.
        profile = normalize(np.asarray(active[:, ids].T.astype(np.float32) @ centred))
        n_neighbors = int(min(12, len(ids) - 1))
        points = umap.UMAP(n_neighbors=n_neighbors, min_dist=.35, spread=1.2, metric='cosine', random_state=3,
                           init='spectral' if len(ids) > 30 else 'random').fit_transform(profile)
        # Ranks blended with positions: keeps the neighbourhoods but wastes less of the canvas.
        for axis in (0, 1):
            p = points[:, axis]
            rank = np.argsort(np.argsort(p)) / max(1, len(p) - 1)
            xy[ids, axis] = .5 * (p - p.min()) / max(1e-6, np.ptp(p)) + .5 * rank
    return xy


def _neighbours(embeddings, k=NEIGHBOURS):
    """Closest posts to each post, and how close the nearest one is."""
    n = len(embeddings)
    k = min(k, n - 1)
    ids, nearest = np.zeros((n, max(k, 0)), np.int32), np.zeros(n, np.float32)
    if k < 1:
        return ids, nearest
    for start in range(0, n, 1024):
        sims = embeddings[start:start + 1024] @ embeddings.T
        sims[np.arange(len(sims)), np.arange(start, start + len(sims))] = -2
        top = np.argpartition(-sims, k - 1, axis=1)[:, :k]
        order = np.argsort(-np.take_along_axis(sims, top, 1), axis=1)
        ids[start:start + len(sims)] = np.take_along_axis(top, order, 1)
        nearest[start:start + len(sims)] = sims.max(1)
    return ids, nearest


def build_payload(posts, scores, embeddings, model_dir, threshold, sample=False):
    """`scores` and `embeddings` have one row per readable post, in the order they appear in `posts`."""
    labels, kinds = load_concepts(model_dir)
    readable = [i for i, p in enumerate(posts) if p['readable']]
    active_all = (scores > threshold).tocsr()
    totals = np.asarray(active_all.sum(0)).ravel()
    floor = 2 if len(readable) < 1000 else 3
    keep = np.flatnonzero(totals >= floor)
    active = active_all[:, keep].tocsr()
    counts, kind_of = totals[keep], np.array([kinds[c] for c in keep])
    embeddings = embeddings / np.linalg.norm(embeddings, axis=1, keepdims=True)

    xy = _layout(active, embeddings, kind_of)
    near_ids, nearest = _neighbours(embeddings)

    # Concepts that light up on nearly the same posts, so lists can show just one of them.
    binary = active.astype(np.float32)
    both = (binary.T @ binary).tocoo()
    jaccard = both.data / (counts[both.row] + counts[both.col] - both.data)
    twins = [[] for _ in keep]
    for a, b in zip(both.row[jaccard >= .55], both.col[jaccard >= .55]):
        if a != b:
            twins[a].append(int(b))

    local = {int(c): i for i, c in enumerate(keep)}
    kept_scores = scores.tocsr()
    out_posts = []
    for row, i in enumerate(readable):
        p, r = posts[i], kept_scores[row]
        order = np.argsort(-r.data, kind='stable')
        concepts = [local[int(c)] for c, s in zip(r.indices[order], r.data[order]) if s > threshold and int(c) in local]
        out_posts.append([p['id'], p['text'], p['handle'], p['source'],
                          p['posted'] // 86400 if p['posted'] else None, concepts, near_ids[row].tolist(),
                          p['liked'] // 86400 if p['liked'] else None])
    # Two concepts that shorten to the same name keep their full labels, so they can be told apart.
    short = [short_label(labels[c]) for c in keep]
    same = Counter((kinds[c], s) for c, s in zip(keep, short))
    short = [labels[c] if same[kinds[c], s] > 1 else s for c, s in zip(keep, short)]
    ordinary = json.loads(ORDINARY.read_text(encoding='utf-8'))
    tried = np.bincount(np.array(kinds)[np.array(ordinary['counts']) >= 3], minlength=len(KINDS)).tolist()
    odd = np.argsort(nearest, kind='stable')[:40].tolist() if len(readable) > 20 else []
    return {
        'sample': sample,
        'unreadable': len(posts) - len(readable),
        'posts': out_posts,
        'concepts': [[int(c), labels[c], short[i], kinds[c],
                      round(float(xy[i, 0]), 4), round(float(xy[i, 1]), 4), twins[i],
                      ordinary['counts'][c], int(ordinary['names'][c])] for i, c in enumerate(keep)],
        'ordinary': {'posts': ordinary['posts'], 'tried': tried},  # How many concepts of each kind can be compared.
        'odd': odd,
    }


def write_dashboard(payload, output):
    # The web version in site/ uses the same page; here its script goes inside, so the result is one file.
    site = Path(__file__).resolve().parents[1] / 'site'
    template = (site / 'dashboard.html').read_text(encoding='utf-8').replace(
        '<script src="dashboard.js"></script>', '<script>\n' + (site / 'dashboard.js').read_text(encoding='utf-8') + '</script>')
    font = site / 'vendor/space-grotesk.woff2'  # tools/prepare_site.py fetches it. Without it, headings use the system's font.
    if font.exists():
        template = template.replace('vendor/space-grotesk.woff2', 'data:font/woff2;base64,' + base64.b64encode(font.read_bytes()).decode())
    # Post text is untrusted: "<" is escaped so nothing in it can close the script block.
    data = json.dumps(payload, ensure_ascii=False, separators=(',', ':')).replace('<', '\\u003c') \
        .replace('\u2028', '\\u2028').replace('\u2029', '\\u2029')
    before, after = template.split('/*DATA*/')
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(before + data + after, encoding='utf-8')
