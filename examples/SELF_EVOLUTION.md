# Run LensDesigner self-evolution

`train.py` connects the existing curriculum agent, design agent, optical tools,
and trajectory distiller into a sequential self-evolution loop. It improves the
persistent **skill library**, without updating language-model weights.

## Prerequisites

Use the Python environment and dependencies from the main README. Configure:

- `LENS_LIBRARY`: the trusted LensLib `lenses.pkl` file.
- `ZEMAX_BRIDGE_URL`: a ready Windows OpticStudio bridge with CDGM glass data.
- `LENS_LLM_BASE_URL`, `LENS_LLM_MODEL`, and, if needed, `LENS_LLM_API_KEY`:
  the design planner's OpenAI-compatible endpoint.
- `GEMINI_API_KEY` and optionally `GEMINI_BASE_URL`: the curriculum/reranking
  and distillation endpoint.
- `GEMINI_MODEL_SELECT`: the curriculum and retrieval model;
  `GEMINI_MODEL_DISTILL`: the trajectory-distillation model.

Shell variables or the repository-root `.env` file can supply these settings.
The example model settings in the main README also apply here. Run only one
training or inference client at a time against the same OpticStudio bridge.

## Automatic curriculum

From the repository root:

```bash
python train.py --episodes 10 --output runtime/self_evolve
```

For each episode, the runner:

1. Asks the curriculum model to propose a task using previous successful and
   failed specifications and the current learned skills.
2. Validates the numeric targets. FOV is the **full** field angle in degrees;
   EFFL and RMS are in millimeters. Model-generated tasks must satisfy
   `FOV <= 120` and `F-number * EFFL >= 20`, matching the curriculum prompt.
3. Rebuilds the planner prompt, then runs the existing agent on that task with
   the latest skill library and optical feedback.
4. Records the design outcome in the curriculum history, even when the
   trajectory does not produce a new skill.
5. Distills eligible trajectories, verifies and deduplicates proposed skills,
   and persists accepted skills for reuse in subsequent episodes.

New runs start with **empty learned skills**; built-in optical rules and
retrieval strategies remain enabled. You can instead initialize from a saved
library:

```bash
python train.py \
    --initial-skills runtime/previous_run/skills_after.json \
    --episodes 10 \
    --output runtime/self_evolve_next
```

This copies the skills into a new run and starts a fresh curriculum history.
The source snapshot is unchanged. Use `--bundled-skills` instead of
`--initial-skills ...` to initialize from the two illustrative bundled skills.
Neither the example tasks nor bundled skills are the paper's full experimental
curriculum or checkpoint.

## Fixed design tasks

To accumulate skills from a specified sequence instead of model-generated
curriculum tasks:

```bash
python train.py \
    --tasks examples/evolution_tasks.json \
    --output runtime/self_evolve_fixed
```

The input is a JSON array of objects with `fov`, `fnum`, `effl`, and `rms_target`.
`rationale` is optional. By default all tasks are used once; `--episodes N` can
select the first N tasks. This numeric task format differs from the benchmark
runner's `id`/`query` format. Gemini is still required for skill distillation,
even though fixed tasks skip the curriculum model's proposal call.

## Check setup without model calls

```bash
python train.py \
    --tasks examples/evolution_tasks.json \
    --output runtime/self_evolve_preview \
    --dry-run
```

This validates tasks and initial skills and writes the initial snapshots and
plan. It does not call a model, contact OpticStudio, or create a trained
`skills_after.json`. The dry-run path uses only the Python standard library.
Automatic-curriculum dry runs describe the plan without inventing model tasks.

## Saved artifacts

Every command requires a **new output directory**. A real run saves:

```text
runtime/self_evolve/
├── skills_before.json          # initial learned-skill snapshot
├── learned_skills.json         # evolving working library
├── skills_after.json           # final snapshot, also saved on operational failure
├── curriculum_history.json     # feedback from design attempts
├── progress.jsonl              # per-episode results and skill hashes/counts
├── training.json               # run status, completed attempts, snapshot hashes
└── episodes/
    └── 0001/
        ├── task.json
        ├── result.json         # optical outcome and evolution/distillation report
        └── session/            # agent trajectory and available optical artifacts
```

A task that misses its specifications still supplies negative experience, and
the loop continues. Operational exceptions stop the run with a nonzero exit
status and a failure report. A preflight failure saves the initial skill state
as the final state and completes no episodes. Check `training.json` before
using the final snapshot as an evolved library. Ctrl+C also saves the current
skill state and marks the run as interrupted.

Skill growth is not guaranteed: verified designs may reuse an existing skill,
and distillation may reject low-value or duplicate trajectories. Inspect each
`result.json` entry's `evolution.reason`, `distilled`, and `appended` fields to
understand whether a skill was accepted. A run completing its tasks does not
by itself establish better optical performance.

## Compare inference before and after

Use the same query and model/retrieval configuration with both saved snapshots:

```bash
python inference.py \
    --skills runtime/self_evolve/skills_before.json \
    --query 'FOV=35 F/2.8 RMS<0.05' \
    --output runtime/compare_before

python inference.py \
    --skills runtime/self_evolve/skills_after.json \
    --query 'FOV=35 F/2.8 RMS<0.05' \
    --output runtime/compare_after
```

The inference launcher freezes both snapshots, preventing evaluation-time
skill updates. See [README.md](README.md) in this directory for more inference
details. The automatic curriculum and complete optical loop require actual
model services, LensLib, and OpticStudio; offline tests do not measure design
quality or reproduce the paper's results.
