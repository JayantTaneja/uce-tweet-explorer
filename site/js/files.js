// Where the model comes from. Sizes and checksums are fixed, so a changed or damaged file is refused.
// Published from huggingface/, made by tools/build_onnx.py and tools/prepare_site.py. A new release needs its commit here, and new sizes and checksums below.
const UCE = 'https://huggingface.co/jayant-taneja/uce-gemma-ONNX/resolve/e56518da32b6dc4ffd42b04dd8fcf8947de4956c/';

export const FILES = {
  weights: { url: UCE + 'onnx/model_quantized.onnx_data', size: 367816092, sha256: '81eaf6beed0cdfb8b89b36e60536381eb4635ed7914958f017c4a98520fdb186' },
  graph: { url: UCE + 'onnx/model_quantized.onnx', size: 464213, sha256: '075f7ba3b3c1c1ccd920b75ad5c7b204315b8b77e0c8789afed672cc18d6e295' },
  tokenizer: { url: UCE + 'tokenizer.json', size: 32170510, sha256: '4d777ef5bdc1aa36227abdfb77c3e49e7b9c892d16e1b6bda41c393504828be4' },
  tokenizerConfig: { url: UCE + 'tokenizer_config.json', size: 1599, sha256: '17bd5d6e9364ca49a534e1502076593317c298d4a663623091ed45388f004874' },
  names: { url: UCE + 'concepts.json', size: 2896957, sha256: 'f40c3079c51b6abe8011d2f5b0253ed4d769bf0c38bddf9abfe46afe4e2dd577' },
};
export const TOTAL = Object.values(FILES).reduce((s, f) => s + f.size, 0);

/** While developing, tools/serve.py can supply every file from this computer. */
export function useLocalCopy() {
  for (const f of Object.values(FILES)) f.url = new URL('/site/model/' + f.url.slice(UCE.length), location.origin).href;
}
