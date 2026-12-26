"""Work out how often each concept appears in ordinary posts, for the page to compare with: site/ordinary.json.

    python tools/baseline.py            # after tools/baseline_texts.py; takes some minutes on a graphics card

The file holds counts only, no posts. It also has a digit per concept that helps the page use its short name: 1 if it
starts with a proper noun, so it keeps its capital inside a sentence, and 2 if it needs an s, as "Animal" does.
"""
import json
import re
import sys
from collections import Counter
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from likes_explorer import build, encode  # noqa: E402

MODEL = ROOT / 'checkpoints/klpeng/uce-gemma'
texts = [t for t, _ in json.loads((ROOT / '.cache/ordinary_texts.json').read_text('utf-8'))]
if not (ROOT / '.cache/ordinary.npz').exists() and encode._memory_left_gb() < encode.GPU_NEEDS_GB:
    sys.exit(f'This needs {encode.GPU_NEEDS_GB} GB of memory to spare and only {encode._memory_left_gb():.1f} GB is left. Close some apps first.')
scores, _ = encode.encode_texts(texts, MODEL, ROOT / '.cache/ordinary.npz', device='cuda')
active = (scores > json.loads((MODEL / 'example_outputs.json').read_text('utf-8'))['binary_threshold']).tocsr()
labels, kinds = build.load_concepts(MODEL)

# A word is common if some label uses it in lower case.
common = {w for label in labels for w in re.findall(r'(?<![\w“‘"])[a-z][a-z-]+', label)}
# Nouns on their own, not describing the word after them. "Animal-related text" becomes "Animals" if labels mostly say so.
alone = Counter(w for label in labels for w in re.findall(r'(?<![\w“"-])([a-z]+)(?=$|[,;)]| and | or )', label.lower()))


def name_digit(label):
    short = build.short_label(label)
    first, noun = re.match(r'[\w-]+', short), short.lower()
    if label.startswith(short + '-related') and noun.isalpha() and alone[noun + 's'] >= 3 and alone[noun + 's'] > 1.5 * alone[noun]:
        return '2'
    return '0' if first and first[0][1:].islower() and first[0].lower() in common else '1'


names = ''.join(map(name_digit, labels))

(ROOT / 'site/ordinary.json').write_text(json.dumps({
    'source': 'One liked post from each of these accounts in "Dataset of 100m tweets", Enryu, 2023, doi.org/10.5281/zenodo.15086029, CC BY 4.0. Counts only.',
    'posts': active.shape[0], 'counts': np.asarray(active.sum(0)).ravel().astype(int).tolist(), 'names': names,
}, ensure_ascii=False, separators=(',', ':')), 'utf-8')
# For tools/check_chance.mjs, which checks that ordinary posts do not stand out from ordinary posts.
(ROOT / '.cache/check/ordinary.json').write_text(json.dumps({'active': [active[i].indices.tolist() for i in range(active.shape[0])]}), 'utf-8')
print(f'{active.shape[0]:,} posts, {active.nnz / active.shape[0]:.1f} concepts each, '
      f'{(ROOT / "site/ordinary.json").stat().st_size / 1e3:.0f} KB')
