# UCE Tweet Explorer

See the posts you liked and bookmarked on X as a map, and find out what sets you apart.

**[Open the explorer](https://jayanttaneja.github.io/uce-tweet-explorer/)** and choose the archive X gives you. An AI model
tags each post with the concepts it contains, and you get one interactive page: a map of your topics, with those clearly more
common than in ordinary posts in coral, how your interests moved over time, how the posts you like are written, and search.
There is a sample to try first.

**Your posts stay on your device.** The model runs in your browser, nothing is uploaded, and the page can only connect to its
own site and to Hugging Face, where the model comes from. The first visit downloads about 400 MB, which the browser keeps.

## How it works

The model is [UCE Gemma](https://huggingface.co/klpeng/uce-gemma), a Universal Concept Encoder. It turns a text into yes/no
answers for 62,311 concepts that have names, such as "Healthcare and medical topics". The page runs an
[8-bit ONNX build](https://huggingface.co/jayant-taneja/uce-gemma-ONNX) of it with ONNX Runtime Web, on the graphics chip
through WebGPU or, more slowly, on the processor. The rest is counting: which concepts are more common than in 20,000 ordinary
posts, which appear together more than chance would explain, and which rose or fell over time.

The model can apply a concept loosely, so read a few posts behind a number before relying on it.

[docs/how-it-works.md](docs/how-it-works.md) lists every rule and threshold.

## What it runs on

A recent Chrome or Edge on a computer with about 1 GB of memory to spare. Time to read 320 posts of mixed length on one laptop:

| | Seconds |
|---|---|
| NVIDIA GeForce RTX 3050 (laptop) | 7 |
| Intel Iris Xe, built into the processor | 21 |

Browsers on Windows laptops usually pick the built-in chip even when there is a faster card. The page says which one is in use
and how to switch. Safari, Firefox, phones and tablets are untested, and may run out of memory.

## Get your posts

- **Likes:** on X, open Settings > Your account > Download an archive of your data. X tells you when the .zip is ready. It
  holds the text of your likes, but not who wrote them, and long posts are cut short.
- **Bookmarks, and likes with account names:** the open-source browser script
  [twitter-web-exporter](https://github.com/prinsss/twitter-web-exporter) saves what you scroll past on your Bookmarks and
  Likes pages. Export as JSON. It is a third-party tool that runs inside your signed-in X page, so look it over and check X's
  terms before using it.

## Run it with Python instead

`explore.py` makes the same dashboard with the original model in PyTorch. Install PyTorch and then `requirements.txt` in a
virtual environment, and download the model:

    hf download klpeng/uce-gemma --local-dir checkpoints/klpeng/uce-gemma

Put your exports in `data/` and run:

    python explore.py

It writes `dashboard/index.html`, which contains your posts, so be careful who you share it with. Run it again after adding
newer exports; only new posts go through the model. `python explore.py --sample` uses invented posts.

The GPU is used when there is enough memory (about 3.5 GB to spare on Windows), otherwise the CPU, at about 3 posts a second.
Results are kept in `.cache/`, so rebuilding takes seconds.

## Work on the page

`site/` is plain files with no build step. Only the browser libraries and the heading font have to be fetched, at the versions pinned in `tools/`:

    python tools/prepare_site.py vendor
    python tools/serve.py

Then open http://localhost:8770/site/. Add `?cpu` to skip the graphics chip, or `?local` to use model files built in
`huggingface/`. A push to `main` that changes the page publishes it through `.github/workflows/pages.yml`.

- `site/js/`: `archive.js` reads exports, `model.js` runs the model, `insights.js` works out the map and insights,
  `download.js` fetches model files and keeps them, `files.js` lists where they come from, `chip.js` names the graphics
  chip, `app.js` is the page.
- `site/dashboard.html` and `dashboard.js` are the dashboard itself, shared with the Python version. Each section's "How this was
  calculated" is written there too, and takes its examples from the posts being shown.
- `site/clips/` holds the two short animations in those explanations. `python animation/page_clips.py` makes them, with Manim.
- The map on the start page is drawn from the sample. After changing `site/sample.json`, run `node tools/draw_hero.mjs`.
- `likes_explorer/` is the Python version: `ingest.py` reads exports, `encode.py` runs the model, `build.py` works out the
  map and insights. `archive.js` and `insights.js` are ports of `ingest.py` and `build.py`, so change both together and
  compare them:

      python tools/make_checks.py path/to/your-archive.zip
      node tools/check_insights.mjs
      node tools/check_chance.mjs

  Then open http://localhost:8770/check/ to compare the archive readers. The answers contain your posts and stay in `.cache/`.
- `sample/` holds the invented posts and the script that makes them.
- `site/ordinary.json` says how often each concept appears in ordinary posts. To make it again, about 5 minutes on an RTX 3050:

      uv run --no-project --with pyarrow --with huggingface_hub python tools/baseline_texts.py
      python tools/baseline.py

### Build the 8-bit model

The published model is made by two scripts, from `klpeng/uce-gemma` and `onnx-community/embeddinggemma-2-ONNX` in
`checkpoints/`. They need `requirements.txt` and `onnx`:

    python tools/prepare_site.py concepts
    python tools/build_onnx.py

The result goes in `huggingface/`, next to its model card and notices. `site/js/files.js` names the exact published version the
page uses, so a new upload changes nothing until that file is updated. `animation/uce_structure.py` makes the video on the
model card, with Manim.

## Credits

UCE Gemma is the work of Kenny Peng, Jon Kleinberg and Nikhil Garg ([project page](https://kennypeng.me/uce),
[paper](https://arxiv.org/abs/2610.05794), [code](https://github.com/kennylpeng/UCE)), built on Google's
[EmbeddingGemma 2](https://huggingface.co/google/embeddinggemma-2). The 8-bit build starts from
[onnx-community's](https://huggingface.co/onnx-community/embeddinggemma-2-ONNX). The ordinary posts to compare with are from
[Dataset of 100m tweets](https://doi.org/10.5281/zenodo.15086029) by Enryu (CC BY 4.0). This project is not connected with any of
them, or with X.

## License

Copyright 2026 Jayant Taneja. [Apache 2.0](LICENSE). The page also uses the libraries and data listed in
[site/THIRD_PARTY.txt](site/THIRD_PARTY.txt).
