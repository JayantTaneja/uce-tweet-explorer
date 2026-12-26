"""Build an interactive dashboard of the posts you liked and bookmarked on X.

    python explore.py                      use every export in the data folder
    python explore.py archive.zip more.json   use these files instead
    python explore.py --sample             try it on invented posts
"""
import argparse
import json
import os
import sys
from pathlib import Path

# Each maths library otherwise reserves memory for every CPU thread, about 1 GB in total on Windows.
for name in ('OPENBLAS_NUM_THREADS', 'MKL_NUM_THREADS', 'OMP_NUM_THREADS'):
    os.environ.setdefault(name, '1')

ROOT = Path(__file__).resolve().parent
MODEL_DIR = ROOT / 'checkpoints' / 'klpeng' / 'uce-gemma'


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('paths', nargs='*', help='X archive (.zip or folder), or JSON/CSV exports')
    parser.add_argument('--sample', action='store_true', help='use the invented posts in the sample folder')
    parser.add_argument('--as', dest='assume', choices=['liked', 'saved'],
                        help='what to call posts whose file does not say whether they were liked or saved')
    parser.add_argument('--out', type=Path, help='where to write the dashboard')
    parser.add_argument('--batch-size', type=int, default=16, help='lower this if the GPU runs out of memory')
    parser.add_argument('--device', choices=['cuda', 'cpu'])
    args = parser.parse_args()

    from likes_explorer.ingest import LIKED, SAVED, load_posts
    paths = args.paths or [ROOT / ('sample' if args.sample else 'data')]
    posts, report = load_posts(paths, {'liked': LIKED, 'saved': SAVED, None: 0}[args.assume])
    for name, used in report['files']:
        print(f'{name}: {used:,} posts')
    for name, count in report['unlabelled']:
        print(f'{name}: skipped {count:,} posts. The file does not say if they were liked or saved; '
              'rename it to include "likes" or "bookmarks", or add --as liked / --as saved.')
    if report['no_id']:
        print(f"Skipped {report['no_id']:,} rows without a post ID.")
    readable = [p for p in posts if p['readable']]
    if not readable:
        sys.exit(f'No posts with text found in: {", ".join(map(str, paths))}\n'
                 'Put your X archive or exported files in the data folder, or run with --sample.')
    print(f'{len(posts):,} different posts, {len(readable):,} with text to read')

    from likes_explorer.build import build_payload, write_dashboard
    from likes_explorer.encode import encode_texts
    threshold = json.loads((MODEL_DIR / 'config.json').read_text(encoding='utf-8'))['binary_threshold']
    scores, embeddings = encode_texts([p['clean'] for p in readable], MODEL_DIR, ROOT / '.cache' / 'encodings.npz',
                                      args.batch_size, args.device)
    print('Working out the map and insights...', flush=True)
    output = args.out or ROOT / 'dashboard' / ('sample.html' if args.sample else 'index.html')
    write_dashboard(build_payload(posts, scores, embeddings, MODEL_DIR, threshold, args.sample), output)
    print(f'Dashboard ready: {output}')


if __name__ == '__main__':
    main()
