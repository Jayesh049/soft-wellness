Held-out imaging evaluation tree.

Layout (mirrors data/imaging):
  data/imaging-test/<slug>/positive/*.jpg
  data/imaging-test/<slug>/negative/*.jpg
  data/imaging-test/<slug>/metrics.json   # written by eval_imaging.py --test-root

Do not train on this tree. Build it with:

  python ml/scripts/split_imaging_holdout.py

then evaluate:

  python ml/scripts/eval_imaging.py --test-root data/imaging-test

Numbers here are measured. If a slug has no images or no trained model,
metrics.json reports status "no-data" / "no-model" instead of a fake 100%.
