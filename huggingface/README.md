---
license: apache-2.0
base_model: klpeng/uce-gemma
base_model_relation: quantized
library_name: onnx
tags:
- universal-concept-encoder
- interpretability
- text-embeddings
- gemma
- onnxruntime
- webgpu
---

# UCE Gemma, 8-bit ONNX

[UCE Gemma](https://huggingface.co/klpeng/uce-gemma) as a single int8 ONNX graph: token ids in, logits for 62,311
labelled concepts out. It runs in ONNX Runtime, including in the browser with WebGPU or WebAssembly, and is 368 MB
instead of 734 MB.

**Live demo:** [UCE Tweet Explorer](https://jayanttaneja.github.io/uce-tweet-explorer/) runs this model in the browser to map
the posts you liked on X, without uploading them ([source code](https://github.com/JayantTaneja/uce-tweet-explorer)).

This is an unofficial conversion. UCE Gemma is the work of Kenny Peng, Jon Kleinberg and Nikhil Garg; see
[their page](https://kennypeng.me/uce) for the method and how to use the concepts. The int8 backbone comes from
[onnx-community](https://huggingface.co/onnx-community/embeddinggemma-2-ONNX).

## How it works

<video width="100%" controls muted>
  <source src="https://huggingface.co/jayant-taneja/uce-gemma-ONNX/resolve/main/uce-structure.mp4" type="video/mp4">
</video>

EmbeddingGemma 2 (frozen, mean-pooled, L2-normalized) maps a text to a 768-d embedding `x`. The concept layer is a single
linear layer with an independent sigmoid per concept: `score = sigmoid(Wx + b)`, where `W` is 62,311 × 768. A concept is
active if it is in the top 128 and its score exceeds 0.92278, the UCE authors' global threshold. Scores are uncalibrated.

## Use

```python
import json
import numpy as np
import onnxruntime as ort
from huggingface_hub import snapshot_download
from tokenizers import Tokenizer

path = snapshot_download("jayant-taneja/uce-gemma-ONNX", allow_patterns=["onnx/*", "*.json"])
session = ort.InferenceSession(f"{path}/onnx/model_quantized.onnx")
tokenizer = Tokenizer.from_file(f"{path}/tokenizer.json")
tokenizer.enable_padding(pad_id=0)
info = json.load(open(f"{path}/concepts.json", encoding="utf-8"))

def concepts(texts):
    """The active concepts of each text, highest score first."""
    batch = tokenizer.encode_batch(["title: none | text: " + t for t in texts])
    logits, = session.run(["logits"], {
        "input_ids": np.array([b.ids for b in batch]),
        "attention_mask": np.array([b.attention_mask for b in batch])})
    threshold = np.log(info["cutoff"] / (1 - info["cutoff"]))
    return [[info["labels"][c] for c in np.argsort(-row)[: info["top_k"]] if row[c] > threshold] for row in logits]

print(concepts(["I saw a dog ride in the bus"]))
```

The `title: none | text: ` prefix is required. Texts can be up to 8,192 tokens.

## Files

- `onnx/model_quantized.onnx` and `.onnx_data`: the model. Inputs are `input_ids` and `attention_mask`; outputs are
  `logits` (62,311 per text) and `sentence_embedding` (768-d, L2-normalized).
- `concepts.json`: each concept's label and kind (`0` semantic, `1` lexical, `2` language structure), in the order of the
  logits, plus the selection rules `cutoff` and `top_k`.
- `tokenizer.json`, `tokenizer_config.json`: the EmbeddingGemma 2 tokenizer, unchanged.
- `concepts.q8.safetensors` (48 MB, optional): only the concept layer, for embeddings you already have. They must be made
  with the same prefix and pooling. `weight` is int8, with one `scale` and one `bias` per concept:
  `logits = weight @ x * scale + bias`.

## Quantization

Weights are int8 in blocks of 32 (`MatMulNBits`), each block with its own scale; the backbone's blocks also have a zero
point. Activations stay in float32. Avoid float16: EmbeddingGemma 2's activations exceed its range.

Agreement with the original UCE Gemma evaluated in float32, on 2,948 public texts (tweets, news, film reviews,
customer questions, and short texts in 20 languages; 34,046 active concepts):

| | Active concepts kept | Active concepts added |
|---|---|---|
| This model | 99.2% | 1.1% |
| Original in bfloat16, its default | 99.2% | 0.8% |

This measures agreement with the original, not whether the concepts are right.

## License

Apache 2.0, like UCE Gemma and EmbeddingGemma 2. `NOTICE` lists what was changed. Google asks that deployments follow the
[Gemma Prohibited Use Policy](https://ai.google.dev/gemma/prohibited_use_policy).
