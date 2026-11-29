# Inference before and after self-evolution

`inference.py` runs the existing design agent with a **frozen learned-skill
snapshot**. It copies the selected skills into a new output directory, records
their SHA-256 hash, and disables skill distillation and best-RMS updates. Model
inference and optical optimization still run normally.

## Prerequisites

Install the client dependencies and configure LensLib, the planner, and the
Windows OpticStudio bridge as described in the main README. Keep the query,
models, retrieval configuration, and optical settings the same in both runs.
Run the commands below from the repository root, one at a time: the bridge
shares a single mutable OpticStudio session.

## Before self-evolution

The baseline starts with no accumulated learned skills. Built-in optical rules
and retrieval strategies remain enabled. `skills_before.json` is an empty JSON
object, not a trained model checkpoint.

```bash
python inference.py \
    --skills examples/skills_before.json \
    --query 'FOV=35 F/2.8 RMS<0.05' \
    --output runtime/inference_before
```

`--no-learned-skills` is equivalent to loading this empty snapshot. An explicit
empty file is important: without one, the original loader falls back to the
examples in `learned_skills.py`.

## After self-evolution

Run the [self-evolution loop](SELF_EVOLUTION.md) with `python train.py --episodes 10 --output runtime/self_evolve`. It exports `skills_before.json` and `skills_after.json` as well as the working `learned_skills.json` used below. Then load the resulting snapshot explicitly:

```bash
python inference.py \
    --skills runtime/self_evolve/learned_skills.json \
    --query 'FOV=35 F/2.8 RMS<0.05' \
    --output runtime/inference_after
```

The input file must exist. A session that did not produce an eligible new skill
may not have created it; the inference launcher reports that error instead of
silently substituting another library. You can also supply a saved snapshot of
the actual pre-evolution skill library to the first command when comparing two
nonempty libraries.

The repository includes **two illustrative learned skills** in
`learned_skills.py`. To try loading these without producing a new snapshot first:

```bash
python inference.py \
    --bundled-skills \
    --query 'FOV=35 F/2.8 RMS<0.05' \
    --output runtime/inference_bundled
```

These bundled examples are not the full post-evolution library used in the
paper. That library and the paper's complete before/after results are pending
release. A loaded skill is only reused when the retrieval logic considers it
applicable to the query; loading it does not guarantee reuse or improvement.

## Check snapshot loading without running the agent

Add `--dry-run` to any command above. For example:

```bash
python inference.py \
    --bundled-skills \
    --query 'FOV=35 F/2.8 RMS<0.05' \
    --output runtime/inference_preview \
    --dry-run
```

This writes the selected snapshot and command metadata without calling an LLM
or OpticStudio. It uses only the Python standard library.

## Batch inference

```bash
python inference.py \
    --skills runtime/self_evolve/learned_skills.json \
    --testset 'test json' \
    --limit 1 \
    --output runtime/inference_batch
```

Omit `--limit` for the full supplied task file. The included 200-task development
set is separate from the paper's LensArena benchmark; see the evaluation caveats
in the main README.

## Output

Each run requires a new output directory and saves:

- `learned_skills.json`: the frozen input snapshot used by that run.
- `inference.json`: source path, skill count, SHA-256 hash, command, and exit code;
  after a real run it also reports whether the snapshot remained unchanged.
- `result.json` and `result/`: single-query summary and session artifacts.
- `results.jsonl` and `results/`: batch summaries and per-task session artifacts.

Inspect `passed`, `zemax.checks`, and the measured optical values when comparing
runs. `status=verified` only means Zemax measurements were obtained. No numeric
before/after comparison is provided here because these example runs have not
been executed with a model server and OpticStudio.
