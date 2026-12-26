"""Collect ordinary posts to compare with: one liked post from each of about 20,000 accounts.

    uv run --with pyarrow --with huggingface_hub tools/baseline_texts.py

They come from "Dataset of 100m tweets" by Enryu (2023, doi.org/10.5281/zenodo.15086029, CC BY 4.0), read from its copy on
Hugging Face. Only a few parts are read, not all 6 GB. The posts stay in .cache/; tools/baseline.py turns them into
site/ordinary.json, which holds only how often each concept appears.
"""
import json
import random
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pyarrow.parquet as pq
from huggingface_hub import HfFileSystem

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from likes_explorer.ingest import clean_text  # noqa: E402

SOURCE = 'datasets/Zenodo-ML/Twitter100m-Tweets@5c5ed56f53a280be9ad4889efc84b784cfc7e402/'
ACCOUNTS, GROUPS = 20_000, int(sys.argv[1]) if len(sys.argv) > 1 else 50
pick, files = random.Random(7), HfFileSystem(token=False)
names = sorted(f['name'] for f in files.ls(SOURCE, detail=True) if f['name'].endswith('.parquet'))
places = pick.sample([(n, g) for n in names for g in range(8)], GROUPS)


def read(place):
    """One post with at least one like from every account in this part, chosen at random."""
    name, group = place
    mine, seen, found = random.Random(f'{place}'), {}, {}
    with files.open(name, block_size=2 ** 22) as f:
        part = pq.ParquetFile(f)
        if group >= part.num_row_groups:
            return place, {}
        for batch in part.iter_batches(50_000, row_groups=[group], columns=['user', 'tweet', 'likes', 'date']):
            for user, tweet, likes, date in zip(*(c.to_pylist() for c in batch.columns)):
                if not likes or not tweet or tweet.startswith('RT @'):
                    continue
                text = clean_text(tweet)
                if len(re.findall(r'\w', text)) < 3:
                    continue
                seen[user] = seen.get(user, 0) + 1
                if mine.random() < 1 / seen[user]:
                    found[user] = [text, date[:7]]
    return place, found


posts = {}
with ThreadPoolExecutor(4) as pool:
    for i, (place, found) in enumerate(pool.map(read, places), 1):
        posts.update(found)
        if i % 5 == 0:
            print(f'{i} of {len(places)} parts, {len(posts):,} accounts', flush=True)
chosen = sorted(posts)
pick.shuffle(chosen)
chosen = [posts[u] for u in chosen[:ACCOUNTS]]
out = ROOT / '.cache/ordinary_texts.json'
out.write_text(json.dumps(chosen, ensure_ascii=False), encoding='utf-8')
months = sorted(m for _, m in chosen)
print(f'{len(chosen):,} posts from as many accounts, half of them from {months[len(months) // 4]} to {months[3 * len(months) // 4]}')
