"""Build the complete 8-bit UCE Gemma as one ONNX model: token ids in, a score for each concept out.

    .venv\\Scripts\\python.exe tools\\build_onnx.py

It joins two parts into huggingface/onnx/:
- the text model, from onnx-community's 8-bit build of EmbeddingGemma 2. Its weights are copied byte for byte. The steps that
  mix in pictures and sound are taken out, and picture and sound tokens count as padding, as in the original UCE Gemma.
- UCE Gemma's concept layer, rounded here in the same style: 8 bits, in blocks of 32 weights that each have a scale.

Needs `onnx`, and both models in checkpoints/.
"""
import json
import shutil
from pathlib import Path

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper
from safetensors.numpy import load_file

ROOT = Path(__file__).resolve().parents[1]
TEXT_MODEL, UCE, OUT = ROOT / 'checkpoints/onnx-community/embeddinggemma-2-ONNX', ROOT / 'checkpoints/klpeng/uce-gemma', ROOT / 'huggingface'
NAME, BLOCK = 'model_quantized.onnx', 32
EMBEDDED, MERGED = '/model/embed_tokens/Gather/output_0', '/model/multimodal_merge/Reshape_embeds/output_0'


def round_to_8_bits(weight):
    """Whole numbers from 1 to 255, where 128 means zero, and one scale per block."""
    blocks = weight.reshape(len(weight), -1, BLOCK)
    scale = np.maximum(np.abs(blocks).max(-1), 1e-12) / 127
    return (np.rint(blocks / scale[..., None]) + 128).astype(np.uint8), scale.astype(np.float32)


def text_only(graph, placeholders):
    """Feed the word embeddings straight to the first layer, and read picture and sound tokens as padding (0)."""
    keep = [n for n in graph.node if '/multimodal_merge/' not in n.output[0]]
    for node in keep:
        node.input[:] = [EMBEDDED if i == MERGED else i for i in node.input]
    ids, steps = 'input_ids', []
    graph.initializer.append(numpy_helper.from_array(np.array(0, np.int64), '/uce/pad'))
    for token in placeholders:
        graph.initializer.append(numpy_helper.from_array(np.array(token, np.int64), f'/uce/placeholder_{token}'))
        steps += [helper.make_node('Equal', ['input_ids', f'/uce/placeholder_{token}'], [f'/uce/is_{token}'], f'/uce/Equal_{token}'),
                  helper.make_node('Where', [f'/uce/is_{token}', '/uce/pad', ids], [f'/uce/ids_{token}'], f'/uce/Where_{token}')]
        ids = f'/uce/ids_{token}'
    lookup = next(n for n in keep if n.output[0] == EMBEDDED)
    lookup.input[1] = ids
    at = keep.index(lookup)
    del graph.node[:]
    graph.node.extend(keep[:at] + steps + keep[at:])
    inputs = [i for i in graph.input if i.name in ('input_ids', 'attention_mask')]
    del graph.input[:]
    graph.input.extend(inputs)


def main():
    model = onnx.load(TEXT_MODEL / 'onnx' / NAME, load_external_data=False)
    graph, config = model.graph, json.loads((UCE / 'config.json').read_text(encoding='utf-8'))
    text_only(graph, config['text_pipeline']['placeholder_token_ids'])

    layer = load_file(UCE / 'encoder.safetensors')
    concepts, dim = layer['weight'].shape
    quant, scales = round_to_8_bits(layer['weight'])
    graph.node.extend([
        helper.make_node('MatMulNBits', ['sentence_embedding', 'concepts_weight_quant', 'concepts_weight_scales'], ['/uce/concepts/MatMul/output_0'], '/uce/concepts/MatMul',
                         domain='com.microsoft', K=dim, N=concepts, bits=8, block_size=BLOCK),
        helper.make_node('Add', ['/uce/concepts/MatMul/output_0', 'concepts_bias'], ['logits'], '/uce/concepts/Add')])
    embedding = next(o for o in graph.output if o.name == 'sentence_embedding')
    del graph.output[:]
    graph.output.extend([helper.make_tensor_value_info('logits', TensorProto.FLOAT, ['batch_size', concepts]), embedding])

    used = {i for n in graph.node for i in n.input}
    made = {o for n in graph.node for o in n.output}
    weights = [t for t in graph.initializer if t.name in used]
    shapes = [v for v in graph.value_info if v.name in made]
    del graph.initializer[:], graph.value_info[:]
    graph.initializer.extend(weights)
    graph.value_info.extend(shapes)

    (OUT / 'onnx').mkdir(parents=True, exist_ok=True)
    data = OUT / 'onnx' / f'{NAME}_data'
    shutil.copyfile(TEXT_MODEL / 'onnx' / f'{NAME}_data', data)
    with open(data, 'ab') as f:
        for name, values in (('concepts_weight_quant', quant), ('concepts_weight_scales', scales), ('concepts_bias', layer['bias'].astype(np.float32))):
            f.write(b'\0' * (-f.tell() % 4096))
            tensor = TensorProto(name=name, data_type=helper.np_dtype_to_tensor_dtype(values.dtype), dims=values.shape, data_location=TensorProto.EXTERNAL)
            for key, value in (('location', data.name), ('offset', f.tell()), ('length', values.nbytes)):
                tensor.external_data.add(key=key, value=str(value))
            graph.initializer.append(tensor)
            f.write(values.tobytes())
    model.producer_name = 'uce-gemma tools/build_onnx.py'
    graph.name = 'uce-gemma'
    onnx.save(model, OUT / 'onnx' / NAME)
    for name in ('tokenizer.json', 'tokenizer_config.json'):
        shutil.copyfile(TEXT_MODEL / name, OUT / name)
    for path in (OUT / 'onnx' / NAME, data):
        print(f'{path.relative_to(ROOT)}: {path.stat().st_size:,} bytes')
    print(f'{len(graph.node)} steps, inputs {[i.name for i in graph.input]}, outputs {[o.name for o in graph.output]}')


if __name__ == '__main__':
    main()
