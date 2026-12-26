"""Turn post text into UCE concept scores and embeddings, reusing anything already encoded."""
import gc
import hashlib
import json
import os
import sys
import time

import numpy as np
from scipy import sparse

CHECKPOINT_EVERY = 1024  # Posts between saves, so an interrupted run loses little.
CPU_NEEDS_GB, GPU_NEEDS_GB = 2.3, 3.5  # Measured, with a margin.


def _key(text):
    return hashlib.sha256(text.encode()).hexdigest()[:32]


def _load(cache_file, n_concepts, model_tag):
    if cache_file.exists():
        with np.load(cache_file, allow_pickle=False) as z:
            if str(z['model']) == model_tag:
                scores = sparse.csr_matrix((z['data'], z['indices'], z['indptr']), shape=(len(z['keys']), n_concepts))
                return list(z['keys']), scores, z['embeddings']
    return [], sparse.csr_matrix((0, n_concepts), dtype=np.float32), np.empty((0, 768), np.float16)


def _save(cache_file, keys, scores, embeddings, model_tag):
    cache_file.parent.mkdir(parents=True, exist_ok=True)
    partial = cache_file.with_name(cache_file.stem + '.partial.npz')
    np.savez_compressed(partial, keys=np.array(keys), data=scores.data, indices=scores.indices,
                        indptr=scores.indptr, embeddings=embeddings, model=model_tag)
    partial.replace(cache_file)


def _load_model(model_dir, device):
    """Same parts as UCEGemma.from_pretrained, loaded with much less memory.

    AutoTokenizer parses the 32 MB vocabulary into Python objects first; reading the file with the
    tokenizers library directly gives the same tokenizer without that spike.
    """
    import torch
    from transformers import EmbeddingGemma2TextModel, PreTrainedTokenizerFast
    from transformers.utils import logging
    logging.disable_progress_bar()
    sys.path.insert(0, str(model_dir))
    from uce_gemma import UCEGemma, UCEGemmaEncoder
    folder = model_dir / 'gemma_embedder'
    settings = json.loads((folder / 'tokenizer_config.json').read_text(encoding='utf-8'))
    tokenizer = PreTrainedTokenizerFast(tokenizer_file=str(folder / 'tokenizer.json'), pad_token=settings['pad_token'],
                                        padding_side=settings.get('padding_side', 'right'))
    # device_map sends weights straight to the GPU, with no second copy in system memory.
    text_model = EmbeddingGemma2TextModel.from_pretrained(folder, dtype=torch.bfloat16, local_files_only=True,
                                                          device_map={'': device}).eval()
    return UCEGemma(UCEGemmaEncoder.from_pretrained(model_dir, device=device, include_fidelity=False), text_model, tokenizer)


def _memory_left_gb():
    """Memory Windows can still hand out (RAM plus page file); GPU memory counts against it too."""
    if sys.platform != 'win32':
        return float('inf')
    import ctypes
    fields = [('length', ctypes.c_uint32), ('load', ctypes.c_uint32)] + [
        (name, ctypes.c_uint64) for name in ('ram', 'ram_free', 'commit', 'commit_free', 'virtual', 'virtual_free', 'extra')]
    status = type('MemoryStatus', (ctypes.Structure,), {'_fields_': fields})()
    status.length = ctypes.sizeof(status)
    ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status))
    return status.commit_free / 2 ** 30


def _ready_model(model_dir, device):
    """Pick the GPU or CPU by what this PC can spare. Running out makes other programs fail too."""
    left = _memory_left_gb()
    if left < CPU_NEEDS_GB:
        raise SystemExit(f'This PC has only {left:.1f} GB of memory left to give and the model needs {CPU_NEEDS_GB} GB. '
                         'Close some apps or restart the PC, then run this again.')
    import torch
    if device is None:
        device = 'cuda' if torch.cuda.is_available() else 'cpu'
        if device == 'cuda' and left < GPU_NEEDS_GB:
            print(f'Using the CPU, which is slower: the GPU needs {GPU_NEEDS_GB} GB of system memory and only {left:.1f} GB '
                  'is left. Closing apps or restarting the PC frees more.', flush=True)
            device = 'cpu'
    if device == 'cpu':
        torch.set_num_threads(max(1, (os.cpu_count() or 2) // 2))
    return _load_model(model_dir, device), 'the GPU' if device == 'cuda' else 'the CPU'


def encode_texts(texts, model_dir, cache_file, batch_size=16, device=None):
    """Return (scores CSR [texts x concepts], embeddings [texts x 768])."""
    config = json.loads((model_dir / 'config.json').read_text(encoding='utf-8'))
    n_concepts = config['num_features']
    # Scores depend on the concept columns, so a different release must not reuse the cache.
    model_tag = f"{config['model_name']}-{n_concepts}-{config['embedding']['revision'][:12]}"
    keys, scores, embeddings = _load(cache_file, n_concepts, model_tag)
    wanted = [_key(t) for t in texts]
    known = set(keys)
    todo = {k: t for k, t in zip(wanted, texts) if k not in known}
    if todo:
        model, where = _ready_model(model_dir, device)
        print(f'Encoding {len(todo):,} new posts on {where} ({len(texts) - len(todo):,} already done)...', flush=True)
        # Similar lengths together means little padding.
        pending = sorted(todo.items(), key=lambda kv: len(kv[1]))
        start, new_scores, new_embeddings, new_keys = time.time(), [], [], []

        def flush():
            nonlocal keys, scores, embeddings, new_scores, new_embeddings, new_keys
            if new_keys:
                scores = sparse.vstack([scores, *new_scores], format='csr')
                embeddings = np.concatenate([embeddings, *new_embeddings])
                keys = keys + new_keys
                _save(cache_file, keys, scores, embeddings, model_tag)
                new_scores, new_embeddings, new_keys = [], [], []

        for i in range(0, len(pending), batch_size):
            chunk = pending[i:i + batch_size]
            vectors = model.embed([t for _, t in chunk], batch_size=batch_size)
            new_scores.append(model.encoder.encode(vectors, batch_size=batch_size, binary=False))
            new_embeddings.append(vectors.astype(np.float16))
            new_keys += [k for k, _ in chunk]
            if len(new_keys) >= CHECKPOINT_EVERY:
                flush()
                print(f'  {i + len(chunk):,} of {len(pending):,}', flush=True)
        flush()
        print(f'  done in {time.time() - start:.0f}s', flush=True)
        # Drawing the map needs memory too.
        import torch
        del model
        gc.collect()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
    row = {k: i for i, k in enumerate(keys)}
    order = [row[k] for k in wanted]
    return scores[order], embeddings[order].astype(np.float32)
