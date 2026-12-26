"""Make the files that are generated rather than written by hand. Run it after cloning.

    site/vendor/   browser libraries and the heading font from npm, at pinned versions
    huggingface/   the concept names, and the concept layer alone at 8 bits (tools/build_onnx.py makes the whole model)
    site/sample.json   the dashboard for the invented sample posts, ready to show
"""
import base64
import csv
import hashlib
import io
import json
import subprocess
import sys
import tarfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SITE, MODEL, CACHE = ROOT / 'site', ROOT / 'checkpoints/klpeng/uce-gemma', ROOT / '.cache/npm'
PACKAGES = {  # Package: version, and which files to take.
    'onnxruntime-web': ('1.31.0-dev.20260914-8d85527a0', {
        'dist/ort.webgpu.bundle.min.mjs': 'ort/', 'dist/ort-wasm-simd-threaded.asyncify.mjs': 'ort/', 'dist/ort-wasm-simd-threaded.asyncify.wasm': 'ort/',
        'dist/ort.wasm.bundle.min.mjs': 'ort/', 'dist/ort-wasm-simd-threaded.mjs': 'ort/', 'dist/ort-wasm-simd-threaded.wasm': 'ort/'}),
    '@fontsource/space-grotesk': ('5.3.0', {'files/space-grotesk-latin-700-normal.woff2': 'space-grotesk.woff2', 'LICENSE': 'space-grotesk.LICENSE'}),
    '@huggingface/tokenizers': ('0.2.0', {'dist/tokenizers.min.mjs': '', 'LICENSE': 'tokenizers.LICENSE'}),
    'umap-js': ('1.4.0', {'lib/umap-js.min.js': 'umap.mjs', 'LICENSE': 'umap.LICENSE'}),
}


def package(name, version):
    """The package's files, checked against the checksum in tools/npm-lock.json."""
    CACHE.mkdir(parents=True, exist_ok=True)
    lock_file = Path(__file__).with_name('npm-lock.json')
    lock = json.loads(lock_file.read_text('utf-8')) if lock_file.exists() else {}
    saved, key = CACHE / f"{name.replace('/', '_')}-{version}.tgz", f'{name}@{version}'
    if not saved.exists():
        url = f"https://registry.npmjs.org/{name}/-/{name.split('/')[-1]}-{version}.tgz"
        saved.write_bytes(urllib.request.urlopen(url, timeout=300).read())
    blob = saved.read_bytes()
    checksum = 'sha512-' + base64.b64encode(hashlib.sha512(blob).digest()).decode()
    if key not in lock:  # First use of this version: record what npm says it should be.
        info = json.load(urllib.request.urlopen(f'https://registry.npmjs.org/{name}/{version}', timeout=60))
        lock[key] = info['dist']['integrity']
        lock_file.write_text(json.dumps(lock, indent=2) + '\n', 'utf-8')
    if checksum != lock[key]:
        saved.unlink()
        sys.exit(f'{key} does not match its checksum; run this again to download a fresh copy.')
    return tarfile.open(fileobj=io.BytesIO(blob))


def vendor():
    for name, (version, files) in PACKAGES.items():
        archive = package(name, version)
        for source, target in files.items():
            out = SITE / 'vendor' / (target + Path(source).name if target in ('', 'ort/') else target)
            out.parent.mkdir(parents=True, exist_ok=True)
            data = archive.extractfile(f'package/{source}').read()
            if out.name == 'umap.mjs':  # Published only as an old-style script; this makes it importable.
                data = b'const box = {};\n(function () {\n' + data + b'\n}).call(box);\nexport const UMAP = box.UMAP.UMAP;\n'
            out.write_bytes(data)
        print(f'{name} {version}: {len(files)} files')


def concepts():
    import numpy as np  # Here, so that publishing the site needs nothing beyond Python itself.
    from safetensors.numpy import load_file, save_file
    out = ROOT / 'huggingface'  # Published there; its model card and notices are written by hand.
    tensors, config = load_file(MODEL / 'encoder.safetensors'), json.loads((MODEL / 'config.json').read_text('utf-8'))
    weight, bias = tensors['weight'], tensors['bias']
    scale = np.maximum(np.abs(weight).max(1), 1e-12) / 127
    q = np.clip(np.rint(weight / scale[:, None]), -127, 127).astype(np.int8)
    save_file({'weight': q, 'scale': scale.astype(np.float32), 'bias': bias.astype(np.float32)}, out / 'concepts.q8.safetensors')
    with open(MODEL / 'labels.csv', encoding='utf-8', newline='') as f:
        rows = list(csv.DictReader(f))
    kinds = ('semantic', 'lexical', 'language_structure')
    (out / 'concepts.json').write_text(json.dumps({
        'concepts': len(weight), 'dim': weight.shape[1], 'top_k': config['top_k'],
        'cutoff': json.loads((MODEL / 'example_outputs.json').read_text('utf-8'))['binary_threshold'],
        'kinds': ''.join(str(kinds.index(r['category'])) for r in rows), 'labels': [r['label'] for r in rows],
    }, ensure_ascii=False, separators=(',', ':')), 'utf-8')
    for name in ('concepts.q8.safetensors', 'concepts.json'):
        data = (out / name).read_bytes()
        print(f'{name}: {len(data)} bytes, sha256 {hashlib.sha256(data).hexdigest()}')


def sample():
    subprocess.run([sys.executable, ROOT / 'explore.py', '--sample'], check=True, stdout=subprocess.DEVNULL)
    page = (ROOT / 'dashboard/sample.html').read_text('utf-8')
    start = page.index('id="data">') + len('id="data">')
    data = page[start:page.index('</script>', start)]
    (SITE / 'sample.json').write_text(json.dumps(json.loads(data), ensure_ascii=False, separators=(',', ':')), 'utf-8')
    print('sample.json')


if __name__ == '__main__':
    steps = {'vendor': vendor, 'concepts': concepts, 'sample': sample}
    for name in sys.argv[1:] or steps:
        steps[name]()
