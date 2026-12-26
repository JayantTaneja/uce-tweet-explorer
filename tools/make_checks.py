"""Write what the Python version produces, for the web version to be compared with. Output goes to
.cache/check, which is never published: pass your own archive and it will hold your posts.

    python tools/make_checks.py [archive.zip]      then:  node tools/check_insights.mjs
                                                   and:   python tools/serve.py, open /check/
"""
import csv
import json
import random
import sys
import zipfile
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from likes_explorer import build, ingest  # noqa: E402
from likes_explorer.encode import _key, _load  # noqa: E402

MODEL, OUT = ROOT / 'checkpoints/klpeng/uce-gemma', ROOT / '.cache/check'


def save(name, data):
    (OUT / name).write_text(json.dumps(data, ensure_ascii=False), 'utf-8')


def insights(name, paths):
    """Same tags and embeddings in, so any difference in the result comes from the port."""
    config = json.loads((MODEL / 'config.json').read_text('utf-8'))
    tag = f"{config['model_name']}-{config['num_features']}-{config['embedding']['revision'][:12]}"
    keys, scores, embeddings = _load(ROOT / '.cache/encodings.npz', config['num_features'], tag)
    row, posts = {k: i for i, k in enumerate(keys)}, ingest.load_posts(paths)[0]
    order = [row[_key(p['clean'])] for p in posts if p['readable']]
    scores, x = scores[order], embeddings[order].astype(np.float32)
    active = []
    for i in range(len(order)):
        r = scores[i]
        by = np.argsort(-r.data, kind='stable')
        active.append([int(r.indices[j]) for j in by if r.data[j] > config['binary_threshold']])
    save(f'{name}.json', {'posts': posts, 'active': active, 'want': build.build_payload(posts, scores, x, MODEL, config['binary_threshold'])})
    x.astype('<f4').tofile(OUT / f'{name}.f32')
    print(name, len(posts), 'posts')


def chances():
    from scipy.stats import hypergeom
    pick = random.Random(2)
    rows = []
    for _ in range(400):
        n = pick.choice([20, 250, 3000, 40000])
        a, b = pick.randint(1, n), pick.randint(1, max(1, n // pick.choice([1, 5, 50])))
        k = max(0, min(a, b, round(a * b / n + pick.gauss(0, 3) * (a * b / n) ** .5)))
        rows.append([k, a, b, n, float(hypergeom.sf(k - 1, n, a, b))])
    save('chances.json', rows)


def archives():
    """Exports with the awkward things real ones contain, and some they might."""
    pick, folder = random.Random(4), OUT / 'exports'
    folder.mkdir(exist_ok=True)
    sid = lambda n: str((1_700_000_000_000 - ingest.TWITTER_EPOCH_MS + n * 86_400_000) << 22 | n)
    texts = ['Bread &amp; butter https://t.co/abc', 'a &lt;script&gt;alert(1)&lt;/script&gt; b', '&notit; &ampere &#39;quoted&#39; &#x1F600; &hearts; &nosuch; &', '@one @two_ replying  to\u00a0both',
             '\u3000 full width\u3000space ', 'नमस्ते दुनिया, यह एक पोस्ट है', 'مرحبا بالعالم', '日本語のツイート', '👩‍👩‍👧‍👦 🇮🇳', '👍👍👍', 'x https://t.co/a\u2028y http://b.c/d?e=f,g', 'ok', 'Ⅷ ½ ²', '\ttabs\r\nand\nlines\x85next',
             'You’re unable to view this Post because this account owner limits who can view their Posts. Learn more', 'This Post is from a suspended account. Learn more', 'This post was deleted', '@handle', 'https://t.co/only',
             'ends with a handle @someone', '\u200bzero width', '"quoted", with, commas', 'back\\slash and "id": 1234567890123456789, inside', 'İstanbul ŞĞ', 'e\u0301 combining', '\ufeffmarked', '＠fullwidth at']
    texts += [''.join(pick.choice('ab &;#@\n\t"\\é日😀.,:/') for _ in range(pick.randint(1, 60))) for _ in range(150)]
    js = lambda kind, rows, part=0: f'window.YTD.{kind}.part{part} = ' + json.dumps(rows, ensure_ascii=part == 0, indent=2)
    likes = [{'like': {'tweetId': sid(i), 'fullText': t, 'expandedUrl': f'https://twitter.com/i/web/status/{sid(i)}'}} for i, t in enumerate(texts)] + [{'like': {'tweetId': sid(900)}}, {'like': {'tweetId': '20', 'fullText': 'an early post'}}]
    with zipfile.ZipFile(folder / 'twitter-archive.zip', 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('data/tweets.js', js('tweets', [{'tweet': {'id': '9', 'full_text': 'mine'}}]))
        z.writestr('data/like.js', js('like', likes[:120]))
        z.writestr('data/like-part1.js', js('like', likes[120:], 1), zipfile.ZIP_STORED)
        z.writestr('data/bookmark.js', js('bookmark', [{'bookmark': {'tweetId': sid(3), 'fullText': 'a longer version of the same post, saved as well'}}]))
        z.writestr('assets/js/like.js.map', 'not this one')
    with zipfile.ZipFile(folder / 'big.zip', 'w', zipfile.ZIP_DEFLATED) as z:  # The layout used above 4 GB.
        limit, zipfile.ZIP64_LIMIT = zipfile.ZIP64_LIMIT, 10
        with z.open('data/like.js', 'w', force_zip64=True) as f:
            f.write(js('like', likes[:5]).encode())
        z.close()
        zipfile.ZIP64_LIMIT = limit
    save('exports/twitter-Bookmarks-1.json', [
        {'id': sid(0), 'full_text': 'Bread & butter, the full recipe', 'screen_name': 'baker', 'favorited': True, 'bookmarked': True, 'created_at': '2023-11-14 22:13:20 +05:30'},
        {'id': int(sid(500)), 'full_text': 'ID as a number', 'screen_name': '@numbers', 'favorited': False, 'bookmarked': True, 'metadata': {'favorite_count': 12}},
        {'id': '21', 'full_text': 'old, dated one way', 'created_at': '2006-03-21 20:50:14 +05:30'}, {'id': '22', 'full_text': 'old, dated another', 'created_at': 'Tue Mar 21 20:50:14 -0300 2006'},
        {'id': '23', 'full_text': 'old, dated a third', 'created_at': '2006-03-21T20:50:14.000Z'}, {'id': '24', 'full_text': 'old, bad date', 'created_at': 'yesterday'}, {'full_text': 'no id'}])
    save('exports/my-likes.json', {'about': 'wrapped', 'items': [{'url': f'https://x.com/a/status/{sid(600)}', 'text': 'ID from the link', 'username': 'not a handle!'}]})
    with open(folder / 'export_misc.csv', 'w', encoding='utf-8-sig', newline='') as f:
        w = csv.writer(f)
        w.writerows([['Tweet Text', 'URL', 'bookmarked'], ['line one\\nline two, with "quotes"', 'https://x.com/a/status/' + sid(6), 'false'], ['real\nline break', 'https://x.com/a/status/' + sid(700), 'True'], ['no id here', '', ''], [], ['short row']])
    # Likes as X lists them, newest first, some of them of much older posts; the second part comes first in the .zip.
    when, listed = 700, []
    for i in range(90):
        when -= pick.random() * 6
        listed.append({'like': {'tweetId': str(int(sid(0)) + (int((when - (pick.uniform(1, 600) if pick.random() < .2 else 0)) * 86_400_000) << 22) + i), 'fullText': f'like number {i}'}})
    with zipfile.ZipFile(folder / 'ordered.zip', 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('data/like-part1.js', js('like', listed[60:], 1))
        z.writestr('data/like.js', js('like', listed[:60]))
    sets = [['ordered.zip'], ['ordered.zip', 'twitter-Bookmarks-1.json'], ['twitter-archive.zip'], ['big.zip'], ['twitter-archive.zip', 'twitter-Bookmarks-1.json', 'my-likes.json', 'export_misc.csv'], ['export_misc.csv']]
    want = []
    for names in sets:
        posts, report = ingest.load_posts([folder / n for n in names], ingest.LIKED if names == ['export_misc.csv'] else 0)
        want.append({'files': names, 'assume': ingest.LIKED if names == ['export_misc.csv'] else 0, 'posts': [{k: p[k] for k in ('id', 'text', 'handle', 'source', 'posted', 'liked', 'clean', 'readable')} for p in posts],
                     'report': {'files': report['files'], 'noId': report['no_id'], 'unlabelled': report['unlabelled']}})
    save('exports.json', want)
    print('archives:', [len(w['posts']) for w in want], 'posts')


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    labels, _ = build.load_concepts(MODEL)
    save('labels.json', [build.short_label(x) for x in labels])
    chances()
    archives()
    insights('sample', [ROOT / 'sample/likes.json', ROOT / 'sample/bookmarks.json'])
    if len(sys.argv) > 1:
        insights('likes', [sys.argv[1]])
